import "./trocas.css";
import { api, ApiError, type Card, type FoundOffer, type Rarity, type TradePerson, type Trades } from "./api";
import { cardBackElement, cardElement, el, rarityText } from "./card";
import { locale, pick, t } from "./i18n";

// Trocas entre pessoas: uma repetida por outra da mesma raridade, com um código passado por fora do app.
// Confirmação em dois passos: cada pessoa confirma (o lado dela fica verde) e, com as duas confirmadas, a
// troca acontece em 5 segundos, nos quais qualquer uma pode cancelar.
// Quem confere tudo é o servidor (src/services/trocas.ts). Sem conversa, sem lista pública e sem notificação.

type TradesOptions = {
  raritiesById: Map<string, Rarity>;
  cardsById: () => Map<string, Card>;
  /** Cartas da pessoa agora, com a quantidade. */
  owned: () => Map<string, { quantity: number }>;
  /** Já abre oferecendo esta carta. */
  offerCardId?: string;
  /** Uma troca terminou: hora de buscar as cartas de novo. */
  onChanged: () => void;
};

type Mode = "home" | "offer" | "code" | { code: string; found: FoundOffer };

/** De quanto em quanto tempo a tela confere sozinha: devagar esperando alguém, rápido durante a confirmação. */
const checkEvery = 15_000;
const checkFastEvery = 2_000;

type Sides = NonNullable<Extract<Trades, { on: true }>["offer"]>;

export const personLabel = (person: TradePerson | null) => (person ? (person.username ? `${person.name} (@${person.username})` : person.name) : "");
const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : t().tradeError);

/** Liga ou desliga as trocas na conta. Usado aqui e em Configurações. */
export async function saveTradesSetting(on: boolean) {
  return api<Trades>("/api/trades/setting", { method: "PUT", body: JSON.stringify({ on }) });
}

export function tradesPage(options: TradesOptions) {
  const { raritiesById } = options;
  const cardOf = (id: string) => options.cardsById().get(id);
  const root = el("section", { class: "trades" });
  let trades: Trades | null = null;
  let mode: Mode = "home";
  let picked: string | null = options.offerCardId ?? null;
  if (picked) mode = "offer";
  /** Carta que acabou de chegar. */
  let gained: { card: Card; from: string } | null = null;
  let message = "";
  let busy = false;
  /** Hora (relógio do aparelho) em que a troca acontece, depois que os dois confirmaram. */
  let deadline: number | null = null;

  const post = <T = Trades>(path: string, body: object) => api<T>(`/api/trades/${path}`, { method: "POST", body: JSON.stringify(body) });
  const rarityName = (card: Card) => {
    const rarity = raritiesById.get(card.rarity)!;
    return pick(rarity.name, rarity.nameEn);
  };

  /** Faz uma ação de cada vez e mostra o erro na própria tela. */
  async function run(action: () => Promise<void>, onUnknown?: () => void) {
    if (busy) return;
    busy = true;
    message = "";
    root.querySelectorAll("button").forEach((button) => (button.disabled = true));
    try {
      await action();
    } catch (error) {
      message = messageOf(error);
      // Sem resposta clara do servidor, a ação pode ter sido gravada mesmo assim.
      if (onUnknown && !(error instanceof ApiError && error.status < 500)) {
        message = t().tradeUnknown;
        onUnknown();
      }
      // O outro lado pode ter mudado algo: mostra como está agora.
      await refresh().catch(() => undefined);
    }
    busy = false;
    draw();
  }

  async function refresh() {
    trades = await api<Trades>("/api/trades");
    const active = activeTrade();
    deadline = active?.msLeft != null ? performance.now() + active.msLeft : null;
    if (trades.on && trades.results.length) {
      const done = trades.results.find((result) => result.done && result.get);
      if (done) {
        gained = { card: done.get!, from: personLabel(done.other) };
        options.onChanged();
      } else if (!gained) {
        message = t().tradeCancelled;
      }
      post("seen", {}).catch(console.error);
    }
  }

  const button = (label: string, action: () => void, className = "button") => el("button", { class: className, type: "button", onclick: action }, label);
  const go = (next: Mode) => {
    mode = next;
    message = "";
    picked = null;
    draw();
  };
  const back = () => button(t().back, () => go("home"), "text-button");
  const warning = () => el("p", { class: "trades__warning" }, `⚠️ ${t().tradeWarning}`);

  /** A troca que está na fase de confirmar (oferta ou proposta da pessoa). */
  const activeTrade = (): Sides | null => {
    if (!trades?.on) return null;
    return [trades.offer, trades.proposal].find((entry) => entry?.status === "proposta" && entry.get && entry.give) ?? null;
  };

  /** Carta de um lado da troca. Quem não tem a carta vê o verso neutro, o nome e a raridade. ok: o dono do lado confirmou. */
  function side(title: string, card: Card | null, from?: string, ok?: boolean) {
    if (!card) return null;
    const rarity = raritiesById.get(card.rarity)!;
    return el(
      "div",
      { class: `trades__side ${ok ? "is-ok" : ""}` },
      el("h3", {}, title),
      el("div", { class: "trades__card" }, cardElement(card, { rarity, owned: Boolean(card.image), sharp: true })),
      el("strong", {}, card.name),
      el("span", { style: rarityText(rarity.color) }, `${rarity.symbol} ${rarityName(card)}`),
      card.collection ? el("small", { class: "muted" }, card.collection) : null,
      from ? el("small", { class: "muted" }, t().tradeFrom(from)) : null,
      ok === undefined ? null : el("span", { class: "trades__ok" }, ok ? t().tradeSideOk : t().tradeSideWaiting),
    );
  }
  const pair = (give: Card | null, get: Card | null, from: string, oks?: { mine: boolean; theirs: boolean }) =>
    el(
      "div",
      { class: "trades__pair" },
      side(t().youGive, give, undefined, oks?.mine),
      el("span", { class: "trades__arrow", ariaHidden: "true" }, "⇄"),
      side(t().youGet, get, from, oks?.theirs),
    );

  /** Segundos que faltam para a troca acontecer (os dois já confirmaram). */
  const secondsLeft = () => (deadline === null ? 0 : Math.max(0, Math.ceil((deadline - performance.now()) / 1000)));

  /**
   * Fase de confirmar, igual para os dois lados: cada um confirma e o lado dele fica verde. Com os dois
   * confirmados, a contagem de 5 segundos aparece, e qualquer um pode cancelar até ela acabar.
   */
  function confirmBox(trade: Sides, title: string | null, other: HTMLButtonElement) {
    const name = personLabel(trade.other);
    const setOk = (ok: boolean) => () => void run(async () => void (trades = await post("confirm", { id: trade.id, proposal: trade.proposal, ok })));
    const counting = trade.msLeft !== null;
    const status = counting
      ? el("p", { class: "trades__countdown", role: "status" }, secondsLeft() > 0 ? t().tradeCountdown(secondsLeft()) : t().tradeFinishing)
      : trade.myOk
        ? el("p", { role: "status" }, t().tradeYouConfirmed(name))
        : trade.theirOk
          ? el("p", { role: "status" }, t().tradeTheyConfirmed(name))
          : null;
    const actions = counting
      ? [button(t().cancelCountdown, setOk(false), "button")]
      : trade.myOk
        ? [button(t().undoConfirm, setOk(false))]
        : [button(t().confirmTrade, setOk(true), "button button--primary"), other];
    return el(
      "div",
      { class: `trades__box is-waiting ${counting ? "is-counting" : ""}` },
      title ? el("h2", {}, title) : null,
      pair(trade.give, trade.get, name, { mine: trade.myOk, theirs: trade.theirOk }),
      status,
      el("div", { class: "trades__actions" }, ...actions),
      counting ? null : el("p", { class: "muted" }, t().tradeHowConfirm),
      warning(),
    );
  }

  /** Grade para escolher uma repetida. */
  function picker(entries: { card: Card; quantity: number }[]) {
    return el(
      "div",
      { class: "picker__cards" },
      ...entries.map(({ card, quantity }) => {
        const node = el(
          "button",
          { class: `picker__card ${picked === card.id ? "is-active" : ""}`, type: "button" },
          cardElement(card, { rarity: raritiesById.get(card.rarity)!, owned: true }),
          el("span", {}, card.name),
          el("small", { class: "muted" }, `×${quantity} · ${rarityName(card)}`),
        );
        node.setAttribute("aria-pressed", String(picked === card.id));
        node.addEventListener("click", () => {
          picked = card.id;
          draw();
          // A tela foi desenhada de novo: devolve o foco à carta escolhida (teclado e leitor de tela).
          root.querySelector<HTMLElement>(".picker__card.is-active")?.focus({ preventScroll: true });
        });
        return node;
      }),
    );
  }

  const duplicates = () =>
    [...options.owned()].flatMap(([id, { quantity }]) => {
      const card = cardOf(id);
      return card && !card.special && quantity >= 2 ? [{ card, quantity }] : [];
    });

  // ---------------------------------------------------------------- telas
  function offView() {
    return [
      el("p", {}, t().tradesOffText),
      warning(),
      button(t().tradesTurnOn, () => void run(async () => void (trades = await saveTradesSetting(true))), "button button--primary"),
    ];
  }

  function homeView(data: Extract<Trades, { on: true }>) {
    const { offer, proposal, barrier } = data;
    const blocked =
      barrier === "NEW_ACCOUNT" ? t().tradesNewAccount(data.minPacks, data.minDays) : barrier === "LIMIT" ? t().tradesLimitReached : duplicates().length ? null : t().tradesNoDuplicates;
    return [
      offer ? offerView(offer) : null,
      proposal ? proposalView(proposal) : null,
      offer && proposal
        ? null
        : el(
            "div",
            { class: "trades__box" },
            el("p", {}, t().tradesIntro),
            el("p", { class: "muted" }, t().tradesPerDay(data.perDay)),
            blocked
              ? el("p", { class: "trades__note" }, blocked)
              : el(
                  "div",
                  { class: "trades__actions" },
                  offer ? null : button(t().offerCard, () => go("offer"), "button button--primary"),
                  proposal?.status === "proposta" ? null : button(t().haveCode, () => go("code")),
                ),
          ),
      offer || proposal ? null : warning(),
    ];
  }

  function offerView(offer: Sides) {
    const close = (action: "cancelar" | "recusar") => () => void run(async () => void (trades = await post("close", { id: offer.id, action })));
    if (offer.status === "proposta" && offer.get) return confirmBox(offer, t().tradeProposal, button(t().declineTrade, close("recusar")));
    const code = (offer.code ?? "").replace(/(.{4})(?=.)/g, "$1-");
    const copy = button(t().copyCode, () => {
      navigator.clipboard?.writeText(code).then(
        () => (copy.textContent = t().copied),
        () => selectText(codeText),
      ) ?? selectText(codeText);
    });
    const codeText = el("strong", { class: "trades__code" }, code);
    const until = new Intl.DateTimeFormat(locale(), { dateStyle: "short", timeStyle: "short" }).format(new Date(offer.expiresAt));
    return el(
      "div",
      { class: "trades__box" },
      el("h2", {}, t().yourOffer(offer.give?.name ?? "")),
      codeText,
      el("div", { class: "trades__actions" }, copy, button(t().cancelOffer, close("cancelar"))),
      el("p", { class: "muted" }, t().codeUntil(until)),
      warning(),
      el("p", { role: "status" }, offer.status === "recusada" ? t().codeStillWith(personLabel(offer.other)) : t().waitingFriend),
    );
  }

  function proposalView(proposal: Sides) {
    const name = personLabel(proposal.other);
    const withdraw = button(t().withdraw, () => void run(async () => void (trades = await post("close", { id: proposal.id, action: "desistir" }))));
    if (proposal.status === "recusada") {
      return el(
        "div",
        { class: "trades__box is-waiting" },
        el("p", {}, t().tradeDeclined(name)),
        el("div", { class: "trades__actions" }, button(t().pickAnother, () => void find(proposal.code ?? ""), "button button--primary"), withdraw),
      );
    }
    return confirmBox(proposal, null, withdraw);
  }

  function pickOfferView() {
    const entries = duplicates();
    const send = button(
      t().createCode,
      () =>
        void run(async () => {
          trades = await post("offer", { cardId: picked });
          mode = "home";
          picked = null;
        }),
      "button button--primary",
    );
    send.disabled = !picked;
    return [back(), el("h2", {}, t().whichOffer), entries.length ? picker(entries) : el("p", {}, t().tradesNoDuplicates), el("div", { class: "trades__actions trades__actions--stick" }, send)];
  }

  const find = (code: string) =>
    run(async () => {
      const found = await post<FoundOffer>("find", { code });
      mode = { code, found };
      picked = null;
    });

  function codeView() {
    const input = el("input", { class: "picker__search trades__input", type: "text", maxLength: 30, autocomplete: "off", spellcheck: false, placeholder: "XXXX-XXXX-XXXX", ariaLabel: t().tradeCode });
    input.setAttribute("autocapitalize", "characters");
    const form = el("form", { class: "trades__form" }, el("label", {}, el("span", {}, t().tradeCode), input), el("button", { class: "button button--primary", type: "submit" }, t().seeOffer));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (input.value.trim()) void find(input.value);
    });
    setTimeout(() => input.focus());
    return [back(), form];
  }

  function chooseView({ code, found }: Exclude<Mode, string>) {
    const name = personLabel(found.from);
    const entries = found.choices.flatMap(({ id, quantity }) => {
      const card = cardOf(id);
      return card ? [{ card, quantity }] : [];
    });
    const give = picked ? (cardOf(picked) ?? null) : null;
    const send = button(
      t().sendProposal,
      () =>
        void run(async () => {
          trades = await post("propose", { code, cardId: picked });
          mode = "home";
          picked = null;
        }),
      "button button--primary",
    );
    send.disabled = !picked;
    return [
      back(),
      el("h2", {}, t().offersYou(name, found.card.name)),
      give ? pair(give, found.card, name) : el("div", { class: "trades__pair" }, side(t().youGet, found.card, name)),
      entries.length ? el("p", {}, t().pickToGive) : el("p", { class: "trades__note" }, t().nothingFits),
      entries.length ? picker(entries) : null,
      entries.length ? el("p", {}, t().proposeFinal(name)) : null,
      warning(),
      entries.length ? el("div", { class: "trades__actions trades__actions--stick" }, send) : null,
    ];
  }

  /** A carta vira, como no pacote. */
  function gainedView({ card, from }: { card: Card; from: string }) {
    const front = cardElement(card, { rarity: raritiesById.get(card.rarity)!, owned: true, interactive: true, size: "large" });
    front.classList.add("flip__front");
    const cardBack = cardBackElement();
    cardBack.classList.add("flip__back");
    const flip = el("div", { class: "flip trades__flip" }, el("div", { class: "flip__body" }, cardBack, front));
    setTimeout(() => flip.classList.add("is-flipped"), 700);
    return el(
      "div",
      { class: "trades__box trades__done" },
      el("h2", { role: "status" }, t().tradeDone(card.name)),
      from ? el("p", { class: "muted" }, t().tradeFrom(from)) : null,
      flip,
      button("OK", () => {
        gained = null;
        draw();
      }, "button button--primary"),
    );
  }

  function draw() {
    const { scrollTop } = document.documentElement;
    const content: (HTMLElement | null)[] = !trades
      ? [el("p", { class: "empty" }, message || t().loadingTrades)]
      : gained
        ? [gainedView(gained)]
        : !trades.on
          ? offView()
          : mode === "home"
            ? homeView(trades)
            : mode === "offer"
              ? pickOfferView()
              : mode === "code"
                ? codeView()
                : chooseView(mode);
    root.replaceChildren(
      el("h1", {}, `🔁 ${t().trades}`),
      ...content.filter((node) => node !== null),
      ...(trades && message ? [el("p", { class: "trades__error", role: "alert" }, message)] : []),
    );
    document.documentElement.scrollTop = scrollTop;
  }

  // Confere sozinha só com a tela aberta e quando espera a outra pessoa: a cada 15 segundos, ou a cada 2 durante
  // a confirmação (para o lado da outra pessoa ficar verde logo). A contagem dos 5 segundos anda a cada segundo.
  const state = () =>
    trades?.on ? JSON.stringify([trades.offer, trades.proposal].map((entry) => entry && [entry.id, entry.status, entry.proposal, entry.myOk, entry.theirOk, entry.msLeft !== null])) : "";
  let lastCheck = 0;
  const timer = window.setInterval(() => {
    if (!root.isConnected) return window.clearInterval(timer);
    // Contagem: muda só o número, sem desenhar a tela de novo (o foco continua onde está).
    const countdown = root.querySelector(".trades__countdown");
    if (countdown && deadline !== null) countdown.textContent = secondsLeft() > 0 ? t().tradeCountdown(secondsLeft()) : t().tradeFinishing;
    if (document.hidden || busy || gained || mode !== "home" || !trades?.on || !(trades.offer || trades.proposal)) return;
    const fast = activeTrade() !== null;
    const finished = deadline !== null && performance.now() >= deadline;
    if (!finished && performance.now() - lastCheck < (fast ? checkFastEvery : checkEvery)) return;
    lastCheck = performance.now();
    const before = state();
    refresh()
      .then(() => {
        if (state() !== before || gained) draw();
      })
      .catch(console.error);
  }, 1000);

  draw();
  refresh()
    .then(() => {
      // Já tem oferta aberta: mostra a oferta em vez da escolha.
      if (mode === "offer" && (!trades?.on || trades.offer || trades.barrier)) mode = "home";
    })
    .catch((error) => (message = messageOf(error)))
    .finally(draw);
  return root;
}

function selectText(node: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(node);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}
