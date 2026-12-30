/** "/gratuit": why Portal Home costs nothing, what a family does pay, and what happens if the site goes away. */
import { btn, closing, GITHUB_URL, more, pageHead, rows, sitePage, t } from "./site";

export function whyFreePage(): string {
  return sitePage({
    path: "/gratuit",
    title: ["Pourquoi Portal Home est gratuit", "Why Portal Home is free"],
    description:
      "Portal Home est gratuit parce qu’il coûte très peu à faire tourner : hébergement léger, voix traitée sur le Portal, et votre propre clé Anthropic pour l’assistant. Le détail des coûts.",
    css: CSS,
    main: `
${pageHead(
  ["C’est gratuit parce que ça ne coûte presque rien.", "It’s free because it costs almost nothing to run."],
  [
    "Un service gratuit mérite une explication. Voici où tourne Portal Home, ce que cela coûte, et qui paie quoi.",
    "A free service owes you an explanation. Here is where Portal Home runs, what it costs, and who pays for what.",
  ],
)}

<section class="sec first"><div class="wrap">
  ${rows([
    {
      icon: "layers",
      title: ["Un hébergement qui ne tourne pas à vide", "Hosting that never sits idle"],
      body: `<p>${t(
        "Le service fonctionne sur Cloudflare : Workers, D1, Durable Objects et R2. Il ne travaille que lorsqu’un Portal ou un proche a besoin de lui. Il n’y a ni serveur allumé en permanence, ni carte graphique à louer.",
        "The service runs on Cloudflare: Workers, D1, Durable Objects and R2. It only works when a Portal or a relative needs it. There is no always-on server and no graphics card to rent.",
      )}</p><p><strong>${t("Le coût par famille se compte en centimes, et le projet le prend en charge.", "The cost per family is counted in cents, and the project covers it.")}</strong></p>`,
    },
    {
      icon: "mic",
      title: ["La voix est traitée sur le Portal", "Voice is handled on the Portal"],
      body: `<p>${t(
        "Traiter du son dans le cloud coûte cher. Ici, le Portal s’en charge : le mot de réveil, la reconnaissance de la parole et la voix qui répond tournent sur l’appareil, avec le logiciel libre sherpa-onnx.",
        "Processing audio in the cloud is expensive. Here the Portal does it: the wake word, speech recognition and the voice that answers all run on the device, using the open source sherpa-onnx.",
      )}</p><p><strong>${t("Pas de facture audio à répercuter, et votre salon n’est pas diffusé en continu.", "No audio bill to pass on, and your living room isn’t streamed anywhere.")}</strong></p>`,
    },
    {
      icon: "key",
      title: ["Vous utilisez votre propre clé Anthropic", "You use your own Anthropic key"],
      body: `<p>${t(
        "L’assistant s’appuie sur Claude, d’Anthropic. C’est la seule partie qui coûte vraiment à l’usage. Plutôt que de vous la revendre dans un abonnement, nous vous laissons la payer directement : environ 2 à 5 € par mois pour un usage familial courant.",
        "The assistant relies on Claude, by Anthropic. It is the only part with a real usage cost. Rather than resell it to you inside a subscription, we let you pay for it directly: around €2 to €5 a month for typical family use.",
      )}</p><p><strong>${t("Aucune marge, et un plafond de dépense que vous réglez dans la console Anthropic.", "No markup, and a spending cap you set yourself in the Anthropic Console.")}</strong></p>`,
    },
    {
      icon: "heart",
      title: ["Né pour notre propre famille", "Built for our own family"],
      body: `<p>${t(
        `Portal Home a d’abord été fait pour le Portal d’un grand-père. Il fallait de toute façon le construire et le maintenir ; l’ouvrir à d’autres familles ajoute peu. Le code est ouvert, sur <a href="${GITHUB_URL}" rel="noopener">GitHub</a>.`,
        `Portal Home was first made for one grandfather’s Portal. It had to be built and maintained anyway; opening it to other families adds little. The code is open, on <a href="${GITHUB_URL}" rel="noopener">GitHub</a>.`,
      )}</p><p><strong>${t("Pas d’investisseurs, pas de publicité, pas de revente de données.", "No investors, no ads, no selling of data.")}</strong></p>`,
    },
  ])}
</div></section>

<section class="sec" aria-labelledby="compare"><div class="wrap">
  <div class="sec-head">
    <h2 id="compare">${t("Ce que cela change sur une année", "What it adds up to over a year")}</h2>
    <p>${t(
      "Face à une tablette pour seniors vendue avec son abonnement.",
      "Compared with a tablet for seniors sold with its subscription.",
    )}</p>
  </div>
  <div class="panel cmp">
    <table>
      <thead><tr><td></td><th scope="col">${t("Tablette senior et son service", "Senior tablet and service")}</th><th scope="col" class="us">Portal Home</th></tr></thead>
      <tbody>
        <tr><th scope="row">${t("Appareil", "Device")}</th><td>${t("environ 250 €", "about €250")}</td><td class="us">${t("30 à 60 €, d’occasion", "€30 to €60, used")}</td></tr>
        <tr><th scope="row">${t("Abonnement", "Subscription")}</th><td>${t("20 à 40 € par mois", "€20 to €40 a month")}</td><td class="us">${t("0 €", "€0")}</td></tr>
        <tr><th scope="row">${t("Assistant vocal", "Voice assistant")}</th><td>${t("selon l’offre", "depends on the plan")}</td><td class="us">${t("2 à 5 € par mois, à Anthropic", "€2 to €5 a month, to Anthropic")}</td></tr>
        <tr class="total"><th scope="row">${t("Première année", "First year")}</th><td>${t("490 à 730 €", "€490 to €730")}<span class="bar a" aria-hidden="true"></span></td><td class="us">${t("54 à 120 €", "€54 to €120")}<span class="bar b" aria-hidden="true"></span></td></tr>
      </tbody>
    </table>
  </div>
  <p class="fine note">${t(
    "Ordres de grandeur pour comparer, pas des tarifs relevés chez une marque précise. Le prix d’un Portal d’occasion et la facture Anthropic varient. Si un Portal dort déjà dans un placard, l’appareil ne coûte rien.",
    "Ballpark figures for comparison, not prices taken from a specific brand. The price of a used Portal and the Anthropic bill both vary. If a Portal is already sitting in a cupboard, the device costs nothing.",
  )}</p>
</div></section>

<section class="sec"><div class="wrap duo">
  <div>
    <h2>${t("Et si le site disparaissait un jour ?", "What if the site went away one day?")}</h2>
    <p class="lead">${t(
      "C’est une question légitime pour un projet indépendant. Les photos, l’assistant et les appels passent par ce service : s’il s’arrêtait, tout reste sous votre contrôle et récupérable.",
      "It’s a fair question for an independent project. Photos, the assistant and calls go through this service: if it stopped, everything remains under your control and recoverable.",
    )}</p>
  </div>
  <ul class="dots big">
    <li><strong>${t("Le code est ouvert (licence MIT).", "The code is open (MIT license).")}</strong> ${t(`L’application, le service et l’installeur sont sur <a href="${GITHUB_URL}" rel="noopener">GitHub</a>.`, `The app, the service and the installer are on <a href="${GITHUB_URL}" rel="noopener">GitHub</a>.`)}</li>
    <li><strong>${t("Il peut tourner chez vous.", "You can run it yourself.")}</strong> ${t("Une personne à l’aise avec la technique peut déployer le même service sur son propre compte Cloudflare.", "Someone comfortable with the technical side can deploy the same service on their own Cloudflare account.")}</li>
    <li><strong>${t("Votre clé et vos photos restent vôtres.", "Your key and photos stay yours.")}</strong> ${t("La clé Anthropic se révoque en un clic, et vos albums Google Photos comme Telegram ne dépendent pas de Portal Home.", "Your Anthropic key can be revoked in one click, and your Google Photos albums and Telegram chats do not depend on Portal Home.")}</li>
    <li><strong>${t("L’écran de Meta peut revenir.", "Meta’s screen can come back.")}</strong> ${t("Il est désactivé, pas effacé. <a href=\"/comment-ca-marche#revenir\">Quatre commandes</a> le remettent en place.", "It is turned off, not erased. <a href=\"/comment-ca-marche#revenir\">Four commands</a> put it back.")}</li>
  </ul>
</div></section>

<section class="sec"><div class="wrap"><div class="panel honest">
  <h2>${t("Ce que « gratuit » ne veut pas dire", "What “free” doesn’t mean")}</h2>
  <p>${t(
    "Portal Home est un projet indépendant. Il n’y a ni garantie de disponibilité, ni service client joignable jour et nuit, et ce n’est pas un dispositif médical ou d’urgence. Gardez à portée de main les moyens habituels d’appeler à l’aide.",
    "Portal Home is an independent project. There is no uptime guarantee, no round-the-clock support, and it is not a medical or emergency device. Keep the usual ways of calling for help within reach.",
  )}</p>
  ${more("/confidentialite", "Lire ce que deviennent vos données", "Read what happens to your data")}
</div></div></section>

${closing(
  ["Un Portal, une clé, cinq minutes.", "One Portal, one key, five minutes."],
  ["Le compte est gratuit et ne demande pas de carte bancaire.", "The account is free and asks for no credit card."],
  btn("/inscription", "Créer mon Portal", "Set up my Portal") + btn("/faq", "Lire la FAQ", "Read the FAQ", "ghost"),
)}`,
  });
}

const CSS = String.raw`
.sec.first { padding-top:0; }
.cmp { padding-top:12px; padding-bottom:12px; }
.cmp table { width:100%; border-collapse:collapse; table-layout:fixed; }
.cmp th, .cmp td { text-align:left; vertical-align:top; padding:20px 18px 20px 0; font-weight:400; line-height:1.4; border-top:1px solid var(--line); }
.cmp thead th, .cmp thead td { border-top:0; font-weight:650; }
.cmp tbody th { color:var(--muted); }
.cmp td { color:var(--muted); font-variant-numeric:tabular-nums; }
.cmp thead th:first-of-type { color:var(--muted); }
.cmp .us { color:var(--ink); }
.cmp tbody .us { font-weight:600; }
.cmp thead .us { color:var(--accent); }
.cmp .total td { font-size:clamp(20px,2.4vw,30px); font-weight:700; letter-spacing:-.025em; }
.cmp .total th { padding-top:26px; }
/* Bars share one scale: 730 = 100 %. Solid = low estimate, faded = up to the high one. */
.bar { display:block; height:10px; border-radius:5px; margin-top:12px; width:100%; }
.bar.a { background:linear-gradient(90deg,#8d7f70 67%,#8d7f7055 67%); }
.bar.b { width:16.4%; background:linear-gradient(90deg,var(--accent) 45%,#f29b4b66 45%); }
.note { margin-top:18px; max-width:46em; }
.duo { display:grid; grid-template-columns:1fr 1fr; gap:36px 72px; align-items:start; }
.duo .lead { margin-top:18px; }
.dots.big { gap:22px; color:var(--muted); }
.dots.big strong { color:var(--ink); font-weight:650; }
.honest { display:grid; gap:16px; justify-items:start; }
.honest h2 { font-size:clamp(25px,2.8vw,34px); }
.honest p { color:var(--muted); max-width:44em; }
@media (max-width:820px) { .duo { grid-template-columns:1fr; } }
@media (max-width:520px) {
  .cmp { padding:4px 16px; }
  .cmp table { font-size:14.5px; }
  .cmp th, .cmp td { padding:15px 10px 15px 0; }
  .cmp th:first-child, .cmp thead td { width:31%; }
  .cmp .total td { font-size:18px; }
}
`;
