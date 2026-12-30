/** "/comment-ca-marche": what changes on the Portal, a day with it, the family's tools, the install and the updates. */
import { btn, closing, icon, more, pageHead, points, restoreCode, rows, sitePage, t } from "./site";

const DAY: { time: string; night?: boolean; title: [string, string]; body: [string, string] }[] = [
  {
    time: "08:00",
    title: ["Le comprimé du matin", "The morning pill"],
    body: [
      "Le Portal demande : <q>« Avez-vous pris votre comprimé ? »</q> On répond à voix haute. Si c’est non, ou si personne ne répond, la famille est prévenue sur Telegram.",
      "The Portal asks: <q>“Did you take your pill?”</q> The answer is spoken. If it’s no, or if nobody answers, the family is told on Telegram.",
    ],
  },
  {
    time: "10:30",
    title: ["Les photos de tout le monde", "Everyone’s photos"],
    body: [
      "Les albums Google Photos partagés et les photos envoyées sur Telegram défilent en grand, avec l’heure, la date et la météo. Les photos en hauteur sont réunies en montage, et les vidéos passent sans le son.",
      "Shared Google Photos albums and photos sent on Telegram play full screen, with the time, date and weather. Tall photos are grouped into collages, and videos play without sound.",
    ],
  },
  {
    time: "14:00",
    title: ["Une question, une réponse", "A question, an answer"],
    body: [
      "<q>« Bonjour portail, quel temps fera‑t‑il cette semaine ? »</q> L’assistant répond à voix haute et affiche une grande fiche : la météo, une liste, un chiffre. On continue sans répéter le mot de réveil, puis <q>« merci, c’est tout »</q>.",
      "<q>“Hey Portal, what’s the weather this week?”</q> The assistant answers aloud and shows a large card: the weather, a list, a number. You carry on without repeating the wake word, then say <q>“thanks, that’s all”</q>.",
    ],
  },
  {
    time: "17:30",
    title: ["Un appel de Marie", "A call from Marie"],
    body: [
      "Son visage s’affiche en grand, avec un bouton pour répondre. Pour appeler, on touche un visage ou on dit <q>« appelle Marie »</q>.",
      "Her face fills the screen, with one button to answer. To call, tap a face or say <q>“call Marie”</q>.",
    ],
  },
  {
    time: "22:00",
    night: true,
    title: ["La nuit", "At night"],
    body: [
      "Avec le mode nuit, l’écran s’assombrit et ne garde qu’une horloge discrète. Le reste du temps, il ne s’éteint jamais et ne se verrouille pas.",
      "With night mode on, the screen dims and keeps only a discreet clock. The rest of the time it never turns off and never locks.",
    ],
  },
];

const COMMANDS: { cmd: string; does: [string, string] }[] = [
  { cmd: "/photo", does: ["En légende d’une photo : elle devient votre photo de contact.", "As a photo’s caption: it becomes your contact picture."] },
  { cmd: "/call", does: ["Lancer un appel vidéo avec le Portal.", "Start a video call with the Portal."] },
  { cmd: "/remind 08:00 …", does: ["Ajouter un rappel à l’heure indiquée.", "Add a reminder at the given time."] },
  { cmd: "/reminders", does: ["Voir tous les rappels.", "List every reminder."] },
  { cmd: "/forget 2", does: ["Supprimer un rappel par son numéro.", "Delete a reminder by its number."] },
];

const STEPS: { title: [string, string]; body: [string, string] }[] = [
  { title: ["Le logiciel de Meta s’efface", "Meta’s software steps aside"], body: ["L’écran d’accueil de Meta et les applications gênantes sont désactivés.", "Meta’s home screen and the apps that get in the way are turned off."] },
  { title: ["Portal Home s’installe", "Portal Home is installed"], body: ["L’application, et un petit programme de mise à jour à part.", "The app, plus a small separate updater."] },
  { title: ["Les autorisations sont données", "Permissions are granted"], body: ["Micro, caméra et réglages, sans fenêtre à valider plus tard.", "Microphone, camera and settings, with no pop-up to accept later."] },
  { title: ["Il devient l’écran d’accueil", "It becomes the home screen"], body: ["Le Portal démarre directement sur Portal Home.", "The Portal starts straight into Portal Home."] },
  { title: ["Le Portal rejoint votre compte", "The Portal joins your account"], body: ["Vos réglages, vos photos et votre famille le suivent.", "Your settings, photos and family come with it."] },
  { title: ["L’écran reste allumé", "The screen stays on"], body: ["Quand la page indique « Portal en ligne », débranchez le câble.", "When the page says the Portal is online, unplug the cable."] },
];

export function howItWorksPage(): string {
  return sitePage({
    path: "/comment-ca-marche",
    title: ["Comment ça marche — Portal Home", "How it works — Portal Home"],
    description:
      "Ce que Portal Home change sur un Meta Portal, une journée type pour votre proche, les outils de la famille sur Telegram, et l’installation en 5 minutes depuis Chrome ou Edge.",
    css: CSS,
    main: `
${pageHead(
  ["Cinq minutes de câble, puis tout se fait à distance.", "Five minutes with a cable, then everything is remote."],
  [
    "Portal Home remplace l’écran d’accueil d’un Meta Portal. Voici ce que votre proche voit, ce que vous pouvez faire depuis votre téléphone, et comment se passe l’installation.",
    "Portal Home replaces the home screen of a Meta Portal. Here is what your relative sees, what you can do from your phone, and how the install goes.",
  ],
  `<div class="cta">${btn("/inscription", "Créer mon Portal", "Set up my Portal")}${btn("#installation", "Voir l’installation", "See the install", "ghost")}</div>`,
)}

<section class="sec first" aria-labelledby="h-change"><div class="wrap">
  <div class="sec-head"><h2 id="h-change">${t("Ce qui change sur le Portal", "What changes on the Portal")}</h2></div>
  <div class="ba">
    <div class="panel before"><h3>${t("Avant", "Before")}</h3><ul>
      <li>${t("Un appareil que Meta ne vend plus", "A device Meta no longer sells")}</li>
      <li>${t("Des applications qui s’arrêtent une à une", "Apps that stop working one by one")}</li>
      <li>${t("Un compte Facebook pour s’en servir", "A Facebook account to use it")}</li>
      <li>${t("Des menus à apprendre", "Menus to learn")}</li>
    </ul></div>
    <div class="panel warm after"><h3>${t("Après", "After")}</h3><ul>
      <li>${icon("check")}${t("Un écran calme, toujours allumé", "A calm screen that is always on")}</li>
      <li>${icon("check")}${t("Les photos de la famille, l’heure et la météo", "Family photos, the time and the weather")}</li>
      <li>${icon("check")}${t("Un assistant qui répond à la voix", "An assistant that answers by voice")}</li>
      <li>${icon("check")}${t("De grands boutons, et une famille qui gère le reste", "Big buttons, and a family that handles the rest")}</li>
    </ul></div>
  </div>
  <p class="fine undo">${t("Rien n’est définitif : l’écran de Meta est désactivé, pas effacé. <a href=\"#revenir\">Comment revenir en arrière</a>.", "Nothing is permanent: Meta’s screen is turned off, not erased. <a href=\"#revenir\">How to go back</a>.")}</p>
</div></section>

<section class="sec" aria-labelledby="h-day"><div class="wrap day-wrap">
  <div class="sec-head"><h2 id="h-day">${t("Une journée avec le Portal", "A day with the Portal")}</h2><p>${t("Rien à lancer, rien à fermer. L’écran vit au rythme de la maison.", "Nothing to open, nothing to close. The screen follows the rhythm of the house.")}</p></div>
  <ol class="day">${DAY.map((d) => `<li${d.night ? ' class="night"' : ""}><time>${d.time}</time><div><h3>${t(...d.title)}</h3><p>${t(...d.body)}</p></div></li>`).join("")}</ol>
</div></section>

<section class="sec" aria-labelledby="h-gentle"><div class="wrap"><div class="panel warm gentle">
  <div>
    <h2 id="h-gentle">${t("Patient, même à la dixième fois.", "Patient, even the tenth time.")}</h2>
    <p>${t(
      "Quand la mémoire flanche, un assistant qui corrige fait plus de mal que de bien. Celui-ci suit des règles écrites pour rassurer.",
      "When memory falters, an assistant that corrects does more harm than good. This one follows rules written to reassure.",
    )}</p>
  </div>
  <ul class="dots">
    <li>${t("Des phrases courtes, une idée à la fois", "Short sentences, one idea at a time")}</li>
    <li>${t("Il ne corrige pas et ne contredit pas", "It doesn’t correct and doesn’t argue")}</li>
    <li>${t("Il ne dit jamais « vous l’avez déjà demandé »", "It never says “you already asked”")}</li>
    <li>${t("Il retient les prénoms et les habitudes, et oublie sur demande", "It remembers names and habits, and forgets on request")}</li>
  </ul>
</div></div></section>

<section class="sec" aria-labelledby="h-family"><div class="wrap">
  <div class="sec-head"><h2 id="h-family">${t("La famille s’occupe de tout, de loin", "The family takes care of it all, from afar")}</h2><p>${t(
    "Un QR code, affiché sur le Portal ou dans votre compte, invite les proches sur le bot Telegram. Un message ou une photo envoyés au bot arrivent sur l’écran.",
    "A QR code, shown on the Portal or in your account, invites relatives to the Telegram bot. A message or photo sent to the bot lands on the screen.",
  )}</p></div>
  <div class="tools-grid">
    <div class="panel"><h3>${t("Sur Telegram", "On Telegram")}</h3>
      <dl class="cmds">${COMMANDS.map((c) => `<div><dt><code>${c.cmd}</code></dt><dd>${t(...c.does)}</dd></div>`).join("")}</dl>
      <p class="fine">${t(
        "Le bot prévient aussi la famille : rappel resté sans réponse, Portal Home qui ne répond plus, mise à jour du système par Meta.",
        "The bot also warns the family: a reminder left unanswered, Portal Home no longer responding, a system update from Meta.",
      )}</p>
    </div>
    <div class="account-points"><h3>${t("Dans votre compte", "In your account")}</h3>
    ${points([
      { icon: "screen", title: ["Voir ce qui est affiché", "See what’s on screen"], body: ["L’état du Portal et une capture de l’écran, à la demande.", "The Portal’s status and a screenshot, on request."] },
      { icon: "sliders", title: ["Tout régler sans se déplacer", "Adjust everything without the trip"], body: ["Prénom, mot de réveil, ville, albums photo, vitesse du diaporama, mode nuit.", "Name, wake word, city, photo albums, slideshow speed, night mode."] },
      { icon: "layers", title: ["Relire ce que l’assistant retient", "Review what the assistant remembers"], body: ["Et effacer ce que vous voulez, en un clic.", "And delete anything you like, in one click."] },
    ])}
    ${more("/compte", "Ouvrir mon compte", "Open my account")}</div>
  </div>
</div></section>

<section class="sec" id="installation" aria-labelledby="h-install"><div class="wrap">
  <div class="sec-head"><h2 id="h-install">${t("L’installation, en 5 minutes", "The install, in 5 minutes")}</h2><p>${t("Une seule fois, depuis votre navigateur. Aucun logiciel à télécharger.", "Once, from your browser. No software to download.")}</p></div>
  <div class="install">
    <div class="need"><h3>${t("À préparer", "Have ready")}</h3>
    ${points([
      { icon: "screen", title: ["Un Meta Portal", "A Meta Portal"], body: ["Avec « ADB Enabled » activé dans Réglages → Debug. Testé sur Portal Mini.", "With “ADB Enabled” turned on under Settings → Debug. Tested on Portal Mini."] },
      { icon: "laptop", title: ["Un ordinateur avec Chrome ou Edge", "A computer with Chrome or Edge"], body: ["Firefox, Safari et les téléphones ne savent pas parler à l’USB.", "Firefox, Safari and phones can’t talk to USB devices."] },
      { icon: "usb", title: ["Un câble USB-C de données", "A USB-C data cable"], body: ["Un câble prévu seulement pour la charge ne marchera pas.", "A charge-only cable won’t work."] },
      { icon: "key", title: ["Une clé API Anthropic", "An Anthropic API key"], body: ["À créer sur <a href=\"https://console.anthropic.com/settings/keys\" target=\"_blank\" rel=\"noopener\">console.anthropic.com</a>. Elle sert à l’assistant.", "Create one at <a href=\"https://console.anthropic.com/settings/keys\" target=\"_blank\" rel=\"noopener\">console.anthropic.com</a>. The assistant needs it."] },
    ])}</div>
    <div class="panel"><h3>${t("Ce que fait la page d’installation", "What the install page does")}</h3>
      <ol class="steps6">${STEPS.map((s) => `<li><div><strong>${t(...s.title)}</strong><p>${t(...s.body)}</p></div></li>`).join("")}</ol>
      ${more("/installer", "Aller à l’installation", "Go to the install page")}
    </div>
  </div>
</div></section>

<section class="sec" aria-labelledby="h-after"><div class="wrap">
  <div class="sec-head"><h2 id="h-after">${t("Et après ?", "And afterwards?")}</h2></div>
  ${rows([
    {
      icon: "refresh",
      title: ["Il se met à jour tout seul", "It updates itself"],
      body: `<p>${t(
        "L’interface se met à jour à distance avec Capgo, et les nouvelles versions de l’application s’installent sans rien demander à votre proche.",
        "The interface updates remotely through Capgo, and new versions of the app install without asking your relative anything.",
      )}</p><p>${t(
        "Le programme de mise à jour est une petite application à part. Si Portal Home tombe en panne, elle garde l’accès à distance pour le réparer.",
        "The updater is a small app of its own. If Portal Home breaks, it keeps remote access open so it can be repaired.",
      )}</p>`,
    },
    {
      id: "mises-a-jour",
      icon: "shield",
      title: ["Les mises à jour de Meta sont tenues à l’écart", "Meta’s updates are kept away"],
      body: `<p>${t(
        "L’installation désactive les applications de mise à jour de Meta. Si le système change malgré tout, la famille reçoit une alerte sur Telegram.",
        "The install turns off Meta’s update apps. If the system changes anyway, the family gets an alert on Telegram.",
      )}</p><p>${t(
        "En complément, le « DNS privé » d’Android peut pointer vers un DNS filtré qui bloque les serveurs de Meta. C’est un réglage avancé, que l’installeur ne fait pas pour vous. Si ce DNS coupe le Portal pendant 10 minutes, le programme de mise à jour remet le DNS normal tout seul.",
        "On top of that, Android’s “Private DNS” can point to a filtered DNS that blocks Meta’s servers. This is an advanced setting the installer doesn’t do for you. If that DNS cuts the Portal off for 10 minutes, the updater puts the normal DNS back by itself.",
      )}</p>`,
    },
    {
      id: "revenir",
      icon: "undo",
      title: ["Vous pouvez revenir en arrière", "You can go back"],
      body: `<p>${t(
        "Si une étape de l’installation échoue, un bouton « Remettre l’écran Meta » apparaît sur la page. Plus tard, branchez le Portal en USB à un ordinateur où <code>adb</code> est installé et lancez ces commandes :",
        "If an install step fails, a button to restore Meta’s screen appears on the page. Later on, plug the Portal over USB into a computer with <code>adb</code> installed and run these commands:",
      )}</p>${restoreCode()}`,
    },
  ])}
</div></section>

${closing(
  ["Prêt à redonner vie au Portal ?", "Ready to bring the Portal back to life?"],
  ["Créez le compte maintenant, installez quand vous avez le Portal sous la main.", "Create the account now, install when you have the Portal at hand."],
  btn("/inscription", "Créer mon Portal", "Set up my Portal") + btn("/faq", "Lire la FAQ", "Read the FAQ", "ghost"),
)}`,
  });
}

const CSS = String.raw`
.sec.first { padding-top:0; }
.ba { display:grid; grid-template-columns:5fr 7fr; gap:16px; }
.ba h3 { font-size:24px; letter-spacing:-.02em; margin-bottom:18px; }
.ba ul { display:grid; gap:12px; }
.before { background:none; }
.before h3, .before li { color:var(--muted); }
.after li { display:flex; gap:12px; font-size:19px; line-height:1.4; }
.after .i { color:var(--accent); margin-top:1px; }
.undo { margin-top:18px; }
.day-wrap { display:grid; grid-template-columns:5fr 7fr; gap:24px 48px; align-items:start; }
.day-wrap .sec-head { position:sticky; top:110px; margin:0; }
.day { position:relative; }
.day::before { content:""; position:absolute; left:92px; top:14px; bottom:0; width:2px; background:linear-gradient(var(--accent),#7a5533 70%,var(--line)); }
.day li { display:grid; grid-template-columns:70px 1fr; gap:48px; padding-bottom:40px; position:relative; }
.day li:last-child { padding-bottom:0; }
.day li::after { content:""; position:absolute; left:86px; top:9px; width:14px; height:14px; border-radius:50%; background:var(--accent); box-shadow:0 0 0 5px var(--bg); }
.day li.night::after { background:#6f6257; }
.day time { font-weight:650; font-variant-numeric:tabular-nums; font-size:20px; line-height:1.5; letter-spacing:-.01em; }
.day h3 { font-size:22px; line-height:1.35; }
.day p { color:var(--muted); margin-top:6px; }
.gentle { display:grid; grid-template-columns:6fr 5fr; gap:28px 64px; align-items:center; }
.gentle p { margin-top:14px; font-size:19px; }
.gentle .dots { gap:14px; }
.tools-grid { display:grid; grid-template-columns:7fr 5fr; gap:56px; align-items:start; }
.tools-grid h3, .install h3 { letter-spacing:-.018em; }
.tools-grid > * > h3, .install > * > h3 { font-size:24px; margin-bottom:22px; }
.cmds { margin:0; }
.cmds > div { display:grid; grid-template-columns:11.5em 1fr; gap:4px 20px; padding:15px 0; border-top:1px solid var(--line); }
.cmds > div:last-child { border-bottom:1px solid var(--line); margin-bottom:20px; }
.cmds dt { color:var(--accent); font-weight:600; }
.cmds dd { margin:0; color:var(--muted); }
.account-points { padding-top:clamp(0px,3.4vw,44px); }
.account-points .more { margin-top:22px; }
.install { display:grid; grid-template-columns:5fr 7fr; gap:56px; align-items:start; }
.need { padding-top:clamp(0px,3.4vw,44px); }
.steps6 { counter-reset:s; display:grid; gap:20px; margin-bottom:20px; }
.steps6 li { counter-increment:s; display:flex; gap:16px; }
.steps6 li::before { content:counter(s); flex:none; width:32px; height:32px; border-radius:50%; display:grid; place-items:center; font-weight:700; font-size:16px; background:var(--accent); color:var(--accent-ink); }
.steps6 strong { font-weight:650; }
.steps6 p { color:var(--muted); font-size:17px; }
@media (max-width:900px) {
  .ba, .day-wrap, .gentle, .tools-grid, .install { grid-template-columns:minmax(0,1fr); }
  .tools-grid, .install { gap:40px; }
  .day-wrap .sec-head { position:static; margin-bottom:12px; }
  .need, .account-points { padding-top:0; }
}
@media (max-width:520px) {
  .day::before { left:66px; }
  .day li { grid-template-columns:50px 1fr; gap:36px; }
  .day li::after { left:60px; }
  .day time { font-size:17px; line-height:1.75; }
  .cmds > div { grid-template-columns:1fr; }
}
`;
