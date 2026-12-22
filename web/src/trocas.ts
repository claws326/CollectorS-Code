import "./trocas.css";
import { api, ApiError, type Card, type FoundOffer, type Progress, type Rarity, type TradePerson, type Trades } from "./api";
import { cardBackElement, cardElement, el, rarityText } from "./card";
import { locale, pick, t } from "./i18n";

// Trocas entre pessoas: uma repetida por outra, com um código passado por fora do app.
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

const checkEvery = 15_000;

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

  /** Carta de um lado da troca. Quem não tem a carta vê o verso neutro, o nome e a raridade. */
  function side(title: string, card: Card | null, from?: string) {
    if (!card) return null;
    const rarity = raritiesById.get(card.rarity)!;
    return el(
      "div",
      { class: "trades__side" },
      el("h3", {}, title),
      el("div", { class: "trades__card" }, cardElement(card, { rarity, owned: Boolean(card.image), sharp: true })),
      el("strong", {}, card.name),
      el("span", { style: rarityText(rarity.color) }, `${rarity.symbol} ${rarityName(card)}`),
      card.collection ? el("small", { class: "muted" }, card.collection) : null,
      from ? el("small", { class: "muted" }, t().tradeFrom(from)) : null,
    );
  }
  const pair = (give: Card | null, get: Card | null, from: string) => [
    el("div", { class: "trades__pair" }, side(t().youGive, give), el("span", { class: "trades__arrow", ariaHidden: "true" }, "⇄"), side(t().youGet, get, from)),
    give && get && give.rarity !== get.rarity ? el("p", { class: "trades__note" }, t().rarityDiffers(rarityName(give), rarityName(get))) : null,
  ];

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

  function offerView(offer: NonNullable<Extract<Trades, { on: true }>["offer"]>) {
    const close = (action: "cancelar" | "recusar") => () => void run(async () => void (trades = await post("close", { id: offer.id, action })));
    if (offer.status === "proposta" && offer.get) {
      const confirm = () =>
        void run(async () => {
          const { card } = await post<{ card: Card; after: { progress: Progress | null; rewards: string[] } | null }>("confirm", { id: offer.id, proposal: offer.proposal });
          gained = { card, from: personLabel(offer.other) };
          options.onChanged();
          trades = await api<Trades>("/api/trades").catch(() => trades);
        }, options.onChanged);
      return el(
        "div",
        { class: "trades__box is-waiting" },
        el("h2", {}, t().tradeProposal),
        ...pair(offer.give, offer.get, personLabel(offer.other)),
        warning(),
        el("div", { class: "trades__actions" }, button(t().confirmTrade, confirm, "button button--primary"), button(t().declineTrade, close("recusar"))),
        el("p", { class: "muted" }, t().tradeFinal),
      );
    }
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

  function proposalView(proposal: NonNullable<Extract<Trades, { on: true }>["proposal"]>) {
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
    return el(
      "div",
      { class: "trades__box" },
      ...pair(proposal.give, proposal.get, name),
      el("p", { role: "status" }, t().waitingConfirm(name)),
      el("div", { class: "trades__actions" }, withdraw),
    );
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
      ...(give ? pair(give, found.card, name) : [el("div", { class: "trades__pair" }, side(t().youGet, found.card, name))]),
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

  // Confere sozinha a cada 15 segundos, só com a tela aberta e quando espera a outra pessoa.
  const timer = window.setInterval(() => {
    if (!root.isConnected) return window.clearInterval(timer);
    if (document.hidden || busy || gained || mode !== "home" || !trades?.on || !(trades.offer || trades.proposal)) return;
    const before = JSON.stringify([trades.offer?.proposal, trades.offer?.status, trades.proposal?.status]);
    refresh()
      .then(() => {
        const now = trades?.on ? JSON.stringify([trades.offer?.proposal, trades.offer?.status, trades.proposal?.status]) : "";
        if (now !== before || gained) draw();
      })
      .catch(console.error);
  }, checkEvery);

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
