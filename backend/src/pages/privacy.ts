/**
 * "/confidentialite": what is stored, where, and who can see it. Keep it in step with the code:
 * homes.ts (isolation, key encryption), assistant.ts (what Claude receives, cloud speech fallback),
 * photos.ts (captions), calls.ts (look-in), support.ts (problem reports), util.ts (DataFast, signed links).
 */
import { btn, closing, GITHUB_URL, pageHead, restoreCode, rows, sitePage, t } from "./site";

const TABLE: { what: [string, string]; where: [string, string]; who: [string, string] }[] = [
  {
    what: ["Le son de la pièce", "Sound in the room"],
    where: ["Écouté sur le Portal pour le mot de réveil, jamais enregistré ni diffusé", "Listened to on the Portal for the wake word, never recorded or streamed"],
    who: ["Personne", "Nobody"],
  },
  {
    what: ["Le texte d’une demande", "The text of a request"],
    where: ["Votre espace, environ 7 jours", "Your space, for about 7 days"],
    who: ["Claude (Anthropic), avec votre clé", "Claude (Anthropic), with your key"],
  },
  {
    what: ["Photos et messages envoyés sur Telegram", "Photos and messages sent on Telegram"],
    where: ["Telegram, puis votre espace", "Telegram, then your space"],
    who: ["Votre famille, et Claude pour écrire la légende ou lire un message", "Your family, and Claude to write the caption or read out a message"],
  },
  {
    what: ["Albums Google Photos", "Google Photos albums"],
    where: ["Chez Google, lus par le Portal", "At Google, read by the Portal"],
    who: ["Toute personne qui a le lien de l’album", "Anyone who has the album link"],
  },
  {
    what: ["Rappels et souvenirs", "Reminders and memories"],
    where: ["Votre espace, jusqu’à ce que vous les effaciez", "Your space, until you delete them"],
    who: ["Votre famille, et Claude quand il répond", "Your family, and Claude when it answers"],
  },
  {
    what: ["Votre clé Anthropic", "Your Anthropic key"],
    where: ["Chiffrée dans le service, jamais sur le Portal", "Encrypted in the service, never on the Portal"],
    who: ["Personne ne peut la relire depuis le compte", "Nobody can read it back from the account"],
  },
];

export function privacyPage(): string {
  return sitePage({
    path: "/confidentialite",
    title: ["Confidentialité et sécurité — Portal Home", "Privacy and security — Portal Home"],
    description:
      "Ce que Portal Home enregistre, où, et qui peut le voir : espace isolé par famille, voix traitée sur le Portal, clé Anthropic chiffrée, aucune publicité.",
    css: CSS,
    main: `
${pageHead(
  ["Un écran dans le salon, ça se mérite.", "A screen in the living room has to earn its place."],
  [
    "Il y a un micro, une caméra et des photos de famille. Voici précisément ce qui est enregistré, où, et qui peut le voir.",
    "There is a microphone, a camera and family photos. Here is exactly what is stored, where, and who can see it.",
  ],
)}

<section class="sec first" aria-labelledby="h-who"><div class="wrap">
  <h2 id="h-who" class="mid">${t("Qui voit quoi", "Who sees what")}</h2>
  <table class="who">
    <thead><tr><th scope="col">${t("Donnée", "Data")}</th><th scope="col">${t("Où elle se trouve", "Where it lives")}</th><th scope="col">${t("Qui y a accès", "Who has access")}</th></tr></thead>
    <tbody>${TABLE.map((r) => `<tr><th scope="row">${t(...r.what)}</th><td>${t(...r.where)}</td><td>${t(...r.who)}</td></tr>`).join("")}</tbody>
  </table>
</div></section>

<section class="sec" aria-labelledby="h-detail"><div class="wrap">
  <h2 id="h-detail" class="mid">${t("Dans le détail", "In detail")}</h2>
  ${rows([
    {
      icon: "layers",
      title: ["Un espace séparé par famille", "A separate space per family"],
      body: `<p>${t(
        "Chaque foyer a sa propre base de données (un Durable Object SQLite chez Cloudflare) et son propre dossier de fichiers. Une famille ne peut pas voir les données d’une autre. Les photos et les rapports ne s’ouvrent qu’avec un lien signé.",
        "Each household has its own database (a SQLite Durable Object at Cloudflare) and its own file folder. One family can’t see another’s data. Photos and reports only open with a signed link.",
      )}</p><p>${t(
        "Ce n’est pas du chiffrement de bout en bout : comme pour tout service hébergé, la personne qui administre openportal.store a techniquement accès à l’infrastructure. Si cela vous gêne, vous pouvez héberger le service vous-même.",
        "This is not end-to-end encryption: as with any hosted service, the person running openportal.store technically has access to the infrastructure. If that bothers you, you can host the service yourself.",
      )}</p>`,
    },
    {
      icon: "mic",
      title: ["La voix reste sur le Portal", "Voice stays on the Portal"],
      body: `<p>${t(
        "Le mot de réveil et la reconnaissance de la parole tournent sur l’appareil. Claude ne reçoit jamais de son : il reçoit le texte de la demande et ce qu’il faut pour y répondre, comme les prénoms, les rappels, les souvenirs et les derniers messages.",
        "The wake word and speech recognition run on the device. Claude never receives audio: it receives the text of the request and what it needs to answer, such as names, reminders, memories and recent messages.",
      )}</p><p>${t(
        "Une exception : si la reconnaissance vocale n’est pas prête sur le Portal, par exemple juste après l’installation, la phrase dite après le mot de réveil peut être transcrite par Cloudflare.",
        "One exception: if speech recognition isn’t ready on the Portal, for instance right after the install, the sentence spoken after the wake word may be transcribed by Cloudflare.",
      )}</p>`,
    },
    {
      icon: "eye",
      title: ["La caméra ne s’ouvre jamais en silence", "The camera never opens silently"],
      body: `<p>${t(
        "Elle sert aux appels vidéo. Un proche inquiet, membre du bot Telegram, peut aussi demander à voir la pièce sans que l’on décroche. Dans ce cas l’écran s’allume, un son retentit, le nom de la personne s’affiche avec un gros bouton « Arrêter », et la visite est notée dans les alertes.",
        "It is used for video calls. A worried relative who has joined the Telegram bot can also ask to see the room without anyone picking up. When that happens the screen lights up, a chime plays, the person’s name appears with a large “Stop” button, and the visit is recorded in the alerts.",
      )}</p>`,
    },
    {
      icon: "photo",
      title: ["Google Photos et Telegram", "Google Photos and Telegram"],
      body: `<p>${t(
        "Pour Google Photos, un lien d’album partagé suffit : pas besoin de donner accès à toute votre photothèque. Le bot Telegram ne voit que les messages que les proches lui envoient, et il faut le code d’invitation pour rejoindre votre famille.",
        "For Google Photos, a shared album link is enough: there is no need to open up your whole library. The Telegram bot only sees the messages relatives send it, and the invite code is needed to join your family.",
      )}</p><p>${t(
        "Connecter un compte Google, pour les contacts et l’agenda, est facultatif. L’accès est en lecture seule et se retire depuis votre compte.",
        "Connecting a Google account, for contacts and calendar, is optional. Access is read-only and can be removed from your account.",
      )}</p>`,
    },
    {
      icon: "key",
      title: ["Votre clé Anthropic est chiffrée", "Your Anthropic key is encrypted"],
      body: `<p>${t(
        "Elle est enregistrée chiffrée (AES-GCM) et ne sert qu’à votre foyer. Vous pouvez la changer depuis votre compte, ou la révoquer chez Anthropic. Ce qu’Anthropic fait des demandes reçues relève de ses propres conditions.",
        "It is stored encrypted (AES-GCM) and only used for your household. You can change it from your account, or revoke it at Anthropic. What Anthropic does with the requests it receives is covered by its own terms.",
      )}</p>`,
    },
    {
      icon: "bug",
      title: ["Les rapports de problème", "Problem reports"],
      body: `<p>${t(
        "Quand quelque chose ne marche pas, un rapport technique est créé dans votre espace : versions, journaux, dernière conversation et capture d’écran, sans mot de passe ni clé. Il n’est transmis qu’aux personnes de votre famille qui ont envoyé <code>/support</code> au bot, ou à l’adresse que vous avez réglée.",
        "When something breaks, a technical report is created in your space: versions, logs, the latest conversation and a screenshot, with no passwords or keys. It is only sent to people in your family who sent <code>/support</code> to the bot, or to the address you configured.",
      )}</p>`,
    },
    {
      icon: "chart",
      title: ["La mesure d’audience du site", "Website analytics"],
      body: `<p>${t(
        `Les pages web d’openportal.store utilisent <a href="https://datafa.st/" rel="noopener">DataFast</a> pour compter les visites. Il n’y a pas de publicité, et DataFast n’est pas présent sur l’écran du Portal.`,
        `The openportal.store web pages use <a href="https://datafa.st/" rel="noopener">DataFast</a> to count visits. There are no ads, and DataFast is not present on the Portal’s screen.`,
      )}</p>`,
    },
    {
      icon: "code",
      title: ["Vérifiable par tous", "Open to inspection"],
      body: `<p>${t(
        `Le code de l’application et du service est public (licence MIT) sur <a href="${GITHUB_URL}" rel="noopener">GitHub</a>. Ce qui est écrit ici peut y être vérifié.`,
        `The code of the app and the service is public (MIT license) on <a href="${GITHUB_URL}" rel="noopener">GitHub</a>. What is written here can be checked there.`,
      )}</p>`,
    },
    {
      id: "partir",
      icon: "undo",
      title: ["Effacer et partir", "Deleting and leaving"],
      body: `<p>${t(
        "Depuis votre compte, effacez les souvenirs de l’assistant un par un et retirez les albums. Il n’y a pas encore de bouton pour supprimer un compte entier. Pour couper l’assistant tout de suite, révoquez la clé chez Anthropic.",
        "From your account, delete the assistant’s memories one by one and remove albums. There is no button yet to delete a whole account. To cut the assistant off right away, revoke the key at Anthropic.",
      )}</p><p>${t(
        "Pour retirer Portal Home et remettre l’écran de Meta, branchez le Portal en USB à un ordinateur où <code>adb</code> est installé :",
        "To remove Portal Home and restore Meta’s screen, plug the Portal over USB into a computer with <code>adb</code> installed:",
      )}</p>${restoreCode()}`,
    },
  ])}
  <p class="fine date">${t("Page mise à jour le 30 décembre 2026.", "Page updated on December 30, 2026.")}</p>
</div></section>

${closing(
  ["Encore un doute ?", "Still unsure?"],
  ["Les questions les plus fréquentes ont leur réponse, y compris les plus gênantes.", "The most common questions have an answer, including the awkward ones."],
  btn("/faq#technique", "Lire la FAQ", "Read the FAQ") + btn("/inscription", "Créer mon Portal", "Set up my Portal", "ghost"),
)}`,
  });
}

const CSS = String.raw`
.sec.first { padding-top:0; }
.mid { font-size:clamp(27px,3vw,36px); margin-bottom:26px; }
.who { width:100%; border-collapse:collapse; background:var(--s1); border-radius:24px; overflow:hidden; box-shadow:0 0 0 1px var(--line); }
.who th, .who td { text-align:left; vertical-align:top; padding:18px 26px; line-height:1.45; }
.who thead th { background:var(--s2); font-size:16px; font-weight:600; color:var(--muted); }
.who tbody tr + tr > * { border-top:1px solid var(--line); }
.who tbody th { width:29%; font-weight:620; }
.who td { color:var(--muted); }
.date { margin-top:24px; }
@media (max-width:720px) {
  .who, .who tbody, .who tr, .who th, .who td { display:block; width:auto !important; }
  .who thead { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
  .who tr { padding:18px 20px; }
  .who tbody tr + tr { border-top:1px solid var(--line); }
  .who tbody tr + tr > * { border-top:0; }
  .who th, .who td { padding:0; }
  .who td { margin-top:6px; }
  .who td:last-child { color:var(--ink); }
}
`;
