/** FAQ ("/faq"): five categories, linkable questions (/faq#cout-claude) and FAQPage structured data (French, the default). */
import { accordion, aria, btn, closing, GITHUB_URL, pageHead, plainText, sitePage, t } from "./site";

export interface Faq {
  id: string;
  q: [fr: string, en: string];
  /** Inline HTML only (rendered inside a span). */
  a: [fr: string, en: string];
}

interface Category {
  id: string;
  title: [string, string];
  items: Faq[];
}

const CATEGORIES: Category[] = [
  {
    id: "couts",
    title: ["Gratuité et coûts", "Free, and what it costs"],
    items: [
      {
        id: "pourquoi-gratuit",
        q: ["Pourquoi est-ce gratuit ?", "Why is it free?"],
        a: [
          `Parce que cela coûte très peu à faire tourner. Le service vit sur l’infrastructure légère de Cloudflare, la voix est traitée par le Portal lui-même, et chaque famille utilise sa propre clé Anthropic pour l’assistant. Le détail est sur la page <a href="/gratuit">Pourquoi c’est gratuit</a>.`,
          `Because it costs very little to run. The service lives on Cloudflare’s lightweight infrastructure, voice is handled by the Portal itself, and each family uses its own Anthropic key for the assistant. The details are on the <a href="/gratuit">Why it’s free</a> page.`,
        ],
      },
      {
        id: "cout-claude",
        q: ["Combien coûte l’assistant Claude par mois ?", "How much does the Claude assistant cost per month?"],
        a: [
          `En général quelques euros, autour de 2 à 5 € par mois pour un usage familial. Cela dépend du nombre de questions posées. Vous payez Anthropic directement, au prix d’Anthropic : Portal Home ne prend aucune marge.`,
          `Usually a few euros, around €2 to €5 a month for typical family use. It depends on how many questions are asked. You pay Anthropic directly, at Anthropic’s price: Portal Home adds no markup.`,
        ],
      },
      {
        id: "abonnement",
        q: ["Y a-t-il un abonnement ou des frais cachés ?", "Is there a subscription, or any hidden fee?"],
        a: [
          `Non. Pas d’abonnement, pas de version payante, pas de publicité, et nous ne demandons jamais de carte bancaire. Les deux seules dépenses sont le Portal, si vous n’en avez pas déjà un, et votre consommation chez Anthropic.`,
          `No. No subscription, no paid tier, no ads, and we never ask for a credit card. The only two expenses are the Portal, if you don’t already have one, and your usage at Anthropic.`,
        ],
      },
      {
        id: "plafond",
        q: ["Puis-je plafonner la dépense chez Anthropic ?", "Can I cap what I spend at Anthropic?"],
        a: [
          `Oui. Dans la <a href="https://console.anthropic.com" target="_blank" rel="noopener">console Anthropic</a>, vous fixez une limite de dépense mensuelle. Une fois la limite atteinte, l’assistant ne répond plus jusqu’au mois suivant ou jusqu’à ce que vous la releviez. Les photos continuent de défiler.`,
          `Yes. In the <a href="https://console.anthropic.com" target="_blank" rel="noopener">Anthropic Console</a> you set a monthly spending limit. Once it is reached, the assistant stops answering until the next month or until you raise it. Photos keep playing.`,
        ],
      },
    ],
  },
  {
    id: "installation",
    title: ["Matériel et installation", "Hardware and installation"],
    items: [
      {
        id: "modeles",
        q: ["Quels modèles de Portal fonctionnent ?", "Which Portal models work?"],
        a: [
          `Portal Home est testé sur le Portal Mini. Les autres Portal sous Android, comme le Portal et le Portal+, devraient fonctionner aussi, mais nous n’avons pas pu tous les essayer. Dans tous les cas, l’appareil doit proposer « ADB Enabled » dans Réglages → Debug.`,
          `Portal Home is tested on the Portal Mini. Other Android-based Portals, such as the Portal and Portal+, should work too, but we haven’t been able to try them all. Either way, the device must offer “ADB Enabled” under Settings → Debug.`,
        ],
      },
      {
        id: "ou-acheter",
        q: ["Où trouver un Portal pas cher ?", "Where can I find a cheap Portal?"],
        a: [
          `Meta n’en vend plus, il faut donc chercher d’occasion : Leboncoin, eBay, Vinted, ou le placard d’un proche. Comptez environ 30 à 60 € selon le modèle et l’état. Demandez au vendeur de vérifier que « ADB Enabled » apparaît bien dans Réglages → Debug.`,
          `Meta no longer sells them, so look second-hand: eBay, local classifieds, or a relative’s cupboard. Expect roughly €30 to €60 depending on model and condition. Ask the seller to check that “ADB Enabled” shows up under Settings → Debug.`,
        ],
      },
      {
        id: "chrome-usb",
        q: ["Pourquoi Chrome ou Edge, et un câble USB-C de données ?", "Why Chrome or Edge, and a USB-C data cable?"],
        a: [
          `L’installation se fait depuis la page web, qui parle au Portal par USB. Seuls Chrome et Edge sur ordinateur savent le faire : ni Firefox, ni Safari, ni les téléphones. Un câble prévu uniquement pour la charge ne transporte pas les données et ne marchera pas.`,
          `The install runs from the web page, which talks to the Portal over USB. Only Chrome and Edge on a computer can do that: not Firefox, Safari or phones. A charge-only cable doesn’t carry data and won’t work.`,
        ],
      },
      {
        id: "restaurer",
        q: ["Puis-je tout désinstaller et retrouver l’écran de Meta ?", "Can I uninstall everything and get Meta’s screen back?"],
        a: [
          `Oui. Le logiciel de Meta est désactivé, pas effacé. Si une étape de l’installation échoue, un bouton « Remettre l’écran Meta » apparaît. Plus tard, quatre commandes suffisent, Portal branché en USB : elles sont données sur la page <a href="/comment-ca-marche#revenir">Comment ça marche</a>.`,
          `Yes. Meta’s software is turned off, not erased. If an install step fails, a button to restore Meta’s screen appears. Later on, four commands are enough with the Portal plugged in over USB: they are listed on the <a href="/comment-ca-marche#revenir">How it works</a> page.`,
        ],
      },
    ],
  },
  {
    id: "proche",
    title: ["Pour le proche âgé", "For the older person"],
    items: [
      {
        id: "competences",
        q: ["Faut-il savoir se servir d’une tablette ?", "Do you need to know how to use a tablet?"],
        a: [
          `Non. Les photos défilent toutes seules, et tout le reste se demande à la voix. Pour ceux qui préfèrent toucher l’écran, les boutons sont grands et peu nombreux : Appeler, Photos, Parler, Rappels.`,
          `No. Photos play on their own, and everything else can be asked for by voice. For those who would rather tap, the buttons are large and few: Call, Photos, Talk, Reminders.`,
        ],
      },
      {
        id: "memoire",
        q: ["Est-ce adapté en cas de troubles de la mémoire ?", "Is it suitable for someone with memory problems?"],
        a: [
          `L’assistant suit des règles pensées pour cela : phrases courtes, une idée à la fois, jamais de reproche, il ne corrige pas et ne contredit pas. Il peut répondre dix fois à la même question avec la même gentillesse. Portal Home n’est pas un dispositif médical et ne remplace ni les soignants, ni un système d’urgence.`,
          `The assistant follows rules written for this: short sentences, one idea at a time, no reproach, no correcting and no arguing. It can answer the same question ten times with the same kindness. Portal Home is not a medical device and doesn’t replace carers or an emergency system.`,
        ],
      },
      {
        id: "nuit",
        q: ["L’écran reste-t-il allumé la nuit ?", "Does the screen stay on at night?"],
        a: [
          `Le jour, l’écran ne se met jamais en veille. Pour la nuit, activez le mode nuit depuis votre compte : l’écran s’assombrit et n’affiche plus qu’une horloge discrète, aux heures que vous choisissez.`,
          `During the day, the screen never goes to sleep. For the night, turn on night mode from your account: the screen dims and shows only a discreet clock, during the hours you choose.`,
        ],
      },
      {
        id: "wifi",
        q: ["Que se passe-t-il si le Wi-Fi tombe ?", "What happens if the Wi-Fi drops?"],
        a: [
          `Les photos déjà chargées continuent de défiler et un message discret signale la coupure ; un appui dessus ouvre les réglages Wi-Fi. L’assistant et les appels reviennent avec la connexion. Votre compte indique quand le Portal a été vu pour la dernière fois.`,
          `Photos already loaded keep playing and a small message shows the connection is down; tapping it opens the Wi-Fi settings. The assistant and calls come back with the connection. Your account shows when the Portal was last seen.`,
        ],
      },
    ],
  },
  {
    id: "famille",
    title: ["Famille, photos et appels", "Family, photos and calls"],
    items: [
      {
        id: "facebook",
        q: ["Faut-il un compte Facebook ?", "Is a Facebook account needed?"],
        a: [
          `Pas avec Portal Home : ni pour votre proche, ni pour la famille. Les appels passent par une simple page web ou par Telegram.`,
          `Not with Portal Home: neither for your relative nor for the family. Calls go through an ordinary web page or Telegram.`,
        ],
      },
      {
        id: "photos",
        q: ["Comment envoyer des photos ?", "How do we send photos?"],
        a: [
          `De deux façons. Collez dans votre compte le lien d’un ou plusieurs albums Google Photos partagés : ils se mettent à jour tout seuls, vidéos comprises, sans le son. Ou envoyez une photo au bot Telegram de la famille : elle s’affiche sur le Portal.`,
          `Two ways. Paste the link of one or more shared Google Photos albums into your account: they update by themselves, videos included, without sound. Or send a photo to the family’s Telegram bot: it shows up on the Portal.`,
        ],
      },
      {
        id: "appels",
        q: ["Comment marchent les appels et les alertes ?", "How do calls and alerts work?"],
        a: [
          `Votre proche touche un visage ou dit « appelle Martin ». Vous, vous envoyez <code>/call</code> au bot, puis tout se passe dans le navigateur. Pour un rappel important, le Portal demande si c’est fait ; si la réponse est non, ou s’il n’y a pas de réponse, la famille est prévenue sur Telegram.`,
          `Your relative taps a face or says “call Martin”. You send <code>/call</code> to the bot, and the rest happens in the browser. For an important reminder, the Portal asks whether it’s done; if the answer is no, or if nobody answers, the family is told on Telegram.`,
        ],
      },
      {
        id: "plusieurs",
        q: ["Peut-on être plusieurs dans la famille ?", "Can several relatives join?"],
        a: [
          `Oui. Chacun scanne le QR code d’invitation, affiché sur le Portal ou dans votre compte, et rejoint le bot Telegram. Pour équiper deux foyers différents, créez un Portal Home pour chacun.`,
          `Yes. Everyone scans the invite QR code, shown on the Portal or in your account, and joins the Telegram bot. To equip two different households, create one Portal Home for each.`,
        ],
      },
    ],
  },
  {
    id: "technique",
    title: ["Confidentialité et technique", "Privacy and technical"],
    items: [
      {
        id: "ecoute",
        q: ["Le Portal envoie-t-il le son en continu ?", "Does the Portal stream audio all the time?"],
        a: [
          `Non. Le mot de réveil est détecté sur le Portal, sans rien envoyer. Votre demande y est ensuite transformée en texte, et c’est ce texte qui part vers Claude. Une exception : tant que la reconnaissance vocale n’est pas prête sur l’appareil, par exemple juste après l’installation, la phrase dite après le mot de réveil peut être transcrite par Cloudflare.`,
          `No. The wake word is detected on the Portal, without sending anything. Your request is then turned into text there, and that text is what goes to Claude. One exception: while speech recognition isn’t ready on the device, for instance right after the install, the sentence spoken after the wake word may be transcribed by Cloudflare.`,
        ],
      },
      {
        id: "qui-voit",
        q: ["Qui voit nos photos et nos souvenirs ?", "Who can see our photos and memories?"],
        a: [
          `Votre famille. Chaque foyer a son propre espace de stockage, et les autres familles n’y ont pas accès. Les photos envoyées sur Telegram sont aussi montrées une fois à Claude, avec votre clé, pour écrire leur légende. Le détail est sur la page <a href="/confidentialite">Confidentialité</a>.`,
          `Your family. Each household has its own storage, and other families can’t reach it. Photos sent on Telegram are also shown once to Claude, with your key, to write their caption. The details are on the <a href="/confidentialite">Privacy</a> page.`,
        ],
      },
      {
        id: "cle",
        q: ["Comment ma clé Anthropic est-elle protégée ?", "How is my Anthropic key protected?"],
        a: [
          `Elle est vérifiée, puis enregistrée chiffrée (AES-GCM). Elle ne sert qu’à votre Portal, n’est jamais envoyée à l’appareil, et vous pouvez la remplacer depuis votre compte ou la révoquer chez Anthropic à tout moment.`,
          `It is checked, then stored encrypted (AES-GCM). It is only used for your Portal, is never sent to the device, and you can replace it from your account or revoke it at Anthropic at any time.`,
        ],
      },
      {
        id: "maj-meta",
        q: ["Et si Meta met à jour le Portal ?", "What if Meta updates the Portal?"],
        a: [
          `L’installation désactive les applications de mise à jour de Meta. Si le système change malgré tout, la famille est prévenue sur Telegram. On peut aussi bloquer les serveurs de Meta avec un DNS filtré, un réglage avancé expliqué sur la page <a href="/comment-ca-marche#mises-a-jour">Comment ça marche</a>.`,
          `The install turns off Meta’s update apps. If the system changes anyway, the family is told on Telegram. You can also block Meta’s servers with a filtered DNS, an advanced setting explained on the <a href="/comment-ca-marche#mises-a-jour">How it works</a> page.`,
        ],
      },
    ],
  },
];

const ALL = CATEGORIES.flatMap((c) => c.items);

/** Questions by id, in the given order (landing page preview). */
export const faqItems = (...ids: string[]) =>
  ids.map((id) => {
    const f = ALL.find((x) => x.id === id);
    if (!f) throw new Error(`unknown FAQ id: ${id}`);
    return f;
  });

export function faqPage(): string {
  return sitePage({
    path: "/faq",
    title: ["Questions fréquentes — Portal Home", "Frequently asked questions — Portal Home"],
    description:
      "Prix, modèles de Meta Portal compatibles, installation, troubles de la mémoire, photos, appels vidéo et confidentialité : les réponses sur Portal Home.",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      inLanguage: "fr",
      mainEntity: ALL.map((f) => ({
        "@type": "Question",
        name: plainText(f.q[0]),
        acceptedAnswer: { "@type": "Answer", text: plainText(f.a[0]) },
      })),
    },
    css: CSS,
    main: `
${pageHead(
  ["Vos questions, nos réponses.", "Your questions, answered."],
  ["Ce que les familles veulent savoir avant de se lancer, y compris ce que Portal Home ne fait pas.", "What families want to know before they start, including what Portal Home doesn’t do."],
)}
<div class="wrap faq">
  <nav class="jump" ${aria("Catégories", "Categories")}>${CATEGORIES.map((c) => `<a href="#${c.id}">${t(...c.title)}</a>`).join("")}</nav>
  <div class="cats">
    ${CATEGORIES.map(
      (c) => `<section id="${c.id}" aria-labelledby="h-${c.id}"><h2 id="h-${c.id}">${t(...c.title)}</h2>${c.items.map((f) => accordion(f.id, f.q, f.a)).join("")}</section>`,
    ).join("\n    ")}
    <p class="fine">${t(
      `Une question sur les coûts ou vos données ? Consultez <a href="/gratuit">Pourquoi c’est gratuit</a>, <a href="/confidentialite">Confidentialité</a> ou le code sur <a href="${GITHUB_URL}" rel="noopener">GitHub</a>.`,
      `Questions about costs or your data? Read <a href="/gratuit">Why it’s free</a>, <a href="/confidentialite">Privacy</a> or the code on <a href="${GITHUB_URL}" rel="noopener">GitHub</a>.`,
    )}</p>
  </div>
</div>
${closing(
  ["Prêt à essayer ?", "Ready to try it?"],
  ["Créez le compte maintenant, installez quand vous avez le Portal sous la main.", "Create the account now, install when you have the Portal at hand."],
  btn("/inscription", "Créer mon Portal", "Set up my Portal") + btn("/comment-ca-marche", "Voir comment ça marche", "See how it works", "ghost"),
)}`,
  });
}

const CSS = String.raw`
.faq { display:grid; grid-template-columns:250px minmax(0,1fr); gap:72px; padding-bottom:clamp(72px,9vw,120px); align-items:start; }
.jump { position:sticky; top:102px; display:grid; gap:8px; justify-items:start; }
.jump a { color:var(--ink); text-decoration:none; font-size:16px; line-height:1.3; padding:10px 16px; border:1px solid var(--line); border-radius:999px; background:var(--s1); transition:border-color .2s; }
.jump a:hover { border-color:var(--accent); }
.jump a:focus-visible { border-radius:999px; }
.cats { display:grid; gap:64px; }
.cats h2 { font-size:clamp(25px,2.6vw,32px); margin-bottom:18px; }
@media (max-width:900px) {
  .faq { grid-template-columns:minmax(0,1fr); gap:44px; }
  .jump { position:static; display:flex; flex-wrap:wrap; }
}
`;
