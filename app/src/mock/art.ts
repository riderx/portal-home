// Procedural SVG "photos" and avatar portraits for mock mode (no network, no licensed images).

const enc = (svg: string) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);

export function sunsetSea(): string {
  return enc(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
<defs>
<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b2a5a"/><stop offset=".45" stop-color="#c8577a"/><stop offset=".75" stop-color="#f6a05a"/><stop offset="1" stop-color="#ffd59a"/></linearGradient>
<linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3a66b"/><stop offset=".3" stop-color="#8c4e6e"/><stop offset="1" stop-color="#2a2140"/></linearGradient>
<radialGradient id="g" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff3c4"/><stop offset=".5" stop-color="#ffd37a" stop-opacity=".7"/><stop offset="1" stop-color="#ffb35c" stop-opacity="0"/></radialGradient>
</defs>
<rect width="1600" height="620" fill="url(#s)"/>
<circle cx="1050" cy="560" r="260" fill="url(#g)"/>
<circle cx="1050" cy="575" r="78" fill="#fff0c0"/>
<path d="M0 520 C200 480 330 500 470 540 S760 600 860 610 L0 620Z" fill="#4a2f4a" opacity=".85"/>
<rect y="610" width="1600" height="390" fill="url(#w)"/>
<g fill="#ffe3a8" opacity=".55">${Array.from({ length: 16 }, (_, i) => `<rect x="${960 + Math.sin(i * 1.7) * 70}" y="${630 + i * 22}" width="${180 - i * 8}" height="5" rx="2.5"/>`).join("")}</g>
<path d="M120 760 l50-40 50 40z M170 720 v-90 l60 80z" fill="#1d1626" opacity=".8"/>
</svg>`);
}

export function mountainsLake(): string {
  return enc(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
<defs>
<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6fa3d6"/><stop offset="1" stop-color="#d9ecf5"/></linearGradient>
<linearGradient id="l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5d8fb3"/><stop offset="1" stop-color="#23485e"/></linearGradient>
</defs>
<rect width="1600" height="1000" fill="url(#s)"/>
<g fill="#fff" opacity=".85"><ellipse cx="300" cy="160" rx="140" ry="34"/><ellipse cx="390" cy="140" rx="90" ry="40"/><ellipse cx="1220" cy="220" rx="170" ry="30"/></g>
<path d="M0 560 L260 260 L380 380 L560 150 L760 420 L900 300 L1120 520 L1300 280 L1600 560Z" fill="#7d8ca3"/>
<path d="M560 150 L630 250 L590 240 L560 280 L530 235 L500 250Z M1300 280 L1350 350 L1310 340 L1290 365Z" fill="#f4f7fa"/>
<path d="M0 620 L220 420 L420 560 L640 380 L900 600 L1160 440 L1400 580 L1600 470 L1600 640 L0 640Z" fill="#3f6b4f"/>
<rect y="630" width="1600" height="370" fill="url(#l)"/>
<path d="M0 630 L220 760 L420 680 L640 800 L900 660 L1160 760 L1400 680 L1600 740 L1600 630Z" fill="#2f5a45" opacity=".45"/>
<path d="M0 900 C300 860 600 950 900 900 S1400 860 1600 900 L1600 1000 L0 1000Z" fill="#2d4a33"/>
</svg>`);
}

export function lavender(): string {
  const rows = Array.from({ length: 11 }, (_, i) => {
    const y = 560 + i * i * 4.2 + i * 18;
    return `<path d="M${-200 + i * 10} ${y} Q800 ${y - 30 - i * 3} ${1800 - i * 10} ${y}" stroke="${i % 2 ? "#7b5aa6" : "#9a78c4"}" stroke-width="${10 + i * 5}" fill="none" stroke-linecap="round"/>`;
  }).join("");
  return enc(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7c88f"/><stop offset=".6" stop-color="#fbe3bd"/><stop offset="1" stop-color="#e9d6c8"/></linearGradient></defs>
<rect width="1600" height="1000" fill="url(#s)"/>
<circle cx="330" cy="330" r="70" fill="#fff4d6" opacity=".9"/>
<path d="M0 560 C300 500 600 540 900 520 S1400 500 1600 540 L1600 600 L0 600Z" fill="#a7a27a"/>
<g transform="translate(1180 420)"><rect x="-6" y="0" width="12" height="110" fill="#5b4632"/><circle cx="0" cy="-10" r="70" fill="#5e7a45"/><circle cx="-40" cy="20" r="45" fill="#6d8a50"/></g>
<rect x="900" y="470" width="120" height="70" fill="#e8d2b0"/><path d="M890 472 L960 430 L1030 472Z" fill="#b8643c"/>
<rect y="560" width="1600" height="440" fill="#6a4f8f"/>
${rows}
</svg>`);
}

export function autumnForest(): string {
  const trees = Array.from({ length: 14 }, (_, i) => {
    const x = 60 + i * 115 + (i % 3) * 20;
    const h = 260 + ((i * 53) % 140);
    const c = ["#c8642a", "#e2a23b", "#a8452a", "#d98a2f", "#8f6a2a"][i % 5];
    return `<rect x="${x - 7}" y="${700 - h * 0.35}" width="14" height="${h * 0.5}" fill="#4a3324"/><ellipse cx="${x}" cy="${700 - h * 0.55}" rx="${70 + (i % 4) * 10}" ry="${h * 0.38}" fill="${c}"/>`;
  }).join("");
  return enc(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fb8c9"/><stop offset="1" stop-color="#efe1c6"/></linearGradient>
<linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b47a3c"/><stop offset="1" stop-color="#6b4424"/></linearGradient></defs>
<rect width="1600" height="1000" fill="url(#s)"/>
<path d="M0 520 C400 470 900 540 1600 480 L1600 700 L0 700Z" fill="#8a7a54" opacity=".6"/>
${trees}
<rect y="690" width="1600" height="310" fill="url(#p)"/>
<path d="M700 1000 C760 880 820 780 800 690 L880 690 C900 780 980 880 1080 1000Z" fill="#d9b98a" opacity=".8"/>
<g fill="#e07b30">${Array.from({ length: 40 }, (_, i) => `<ellipse cx="${(i * 97) % 1600}" cy="${740 + ((i * 61) % 240)}" rx="10" ry="5" transform="rotate(${i * 37} ${(i * 97) % 1600} ${740 + ((i * 61) % 240)})"/>`).join("")}</g>
</svg>`);
}

export function gardenPortrait(): string {
  const flowers = Array.from({ length: 26 }, (_, i) => {
    const x = 60 + ((i * 137) % 900);
    const y = 760 + ((i * 89) % 560);
    const c = ["#e9567b", "#f4a23c", "#f6e05a", "#ffffff", "#c06ad3"][i % 5];
    return `<line x1="${x}" y1="${y}" x2="${x + 6}" y2="${y + 140}" stroke="#3f7a3c" stroke-width="6"/><g transform="translate(${x} ${y})">${[0, 72, 144, 216, 288]
      .map((a) => `<ellipse rx="22" ry="11" cx="18" transform="rotate(${a})" fill="${c}"/>`)
      .join("")}<circle r="10" fill="#f3c03b"/></g>`;
  }).join("");
  return enc(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1400" preserveAspectRatio="xMidYMid slice">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe0f2"/><stop offset="1" stop-color="#f2f6e8"/></linearGradient></defs>
<rect width="1000" height="1400" fill="url(#s)"/>
<rect x="0" y="560" width="1000" height="840" fill="#5f9a4c"/>
<path d="M0 600 C300 540 700 640 1000 580 L1000 700 L0 700Z" fill="#7cb262"/>
<rect x="560" y="300" width="300" height="300" fill="#efe0c4"/><path d="M540 310 L710 180 L880 310Z" fill="#b6583a"/><rect x="680" y="460" width="70" height="140" fill="#6b4a33"/><rect x="590" y="360" width="70" height="60" fill="#8fb6d0"/>
${flowers}
</svg>`);
}

export function villageHills(): string {
  const houses = Array.from({ length: 6 }, (_, i) => {
    const x = 500 + i * 120;
    const y = 470 + (i % 2) * 24;
    return `<rect x="${x}" y="${y}" width="90" height="70" fill="${["#f0dcb8", "#e8c9a0", "#f3e6cc"][i % 3]}"/><path d="M${x - 8} ${y + 2} L${x + 45} ${y - 38} L${x + 98} ${y + 2}Z" fill="#b5562f"/><rect x="${x + 20}" y="${y + 22}" width="18" height="18" fill="#6c8aa0"/>`;
  }).join("");
  return enc(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#84b6e0"/><stop offset="1" stop-color="#f3ead2"/></linearGradient></defs>
<rect width="1600" height="1000" fill="url(#s)"/>
<g fill="#fff" opacity=".9"><ellipse cx="1150" cy="150" rx="150" ry="40"/><ellipse cx="1240" cy="125" rx="90" ry="45"/></g>
<path d="M0 560 C300 420 600 470 800 520 S1300 430 1600 520 L1600 1000 L0 1000Z" fill="#8fb36a"/>
${houses}
<rect x="830" y="380" width="40" height="160" fill="#efe3cb"/><path d="M820 385 L850 320 L880 385Z" fill="#9c4a2a"/>
<path d="M0 700 C400 600 900 720 1600 640 L1600 1000 L0 1000Z" fill="#6f9a4e"/>
<path d="M0 820 C500 760 1000 860 1600 790 L1600 1000 L0 1000Z" fill="#567f3c"/>
<g fill="#3d6630">${Array.from({ length: 9 }, (_, i) => `<ellipse cx="${100 + i * 180}" cy="${700 + (i % 3) * 20}" rx="26" ry="60"/>`).join("")}</g>
</svg>`);
}

/** Simple dignified illustrated portrait (head + shoulders) for contact avatars. */
export function portrait(opts: { bg: string; skin: string; hair: string; shirt: string; long?: boolean; beard?: boolean; glasses?: boolean }): string {
  const { bg, skin, hair, shirt } = opts;
  return enc(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
<defs><radialGradient id="b" cx=".5" cy=".35" r=".7"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="#1e1915"/></radialGradient></defs>
<rect width="400" height="400" fill="url(#b)"/>
${opts.long ? `<path d="M110 200 C100 120 150 70 200 70 C255 70 300 120 290 200 L300 300 L100 300Z" fill="${hair}"/>` : ""}
<path d="M60 400 C70 310 130 285 200 285 C270 285 330 310 340 400Z" fill="${shirt}"/>
<rect x="172" y="230" width="56" height="70" rx="20" fill="${skin}"/>
<ellipse cx="200" cy="175" rx="78" ry="92" fill="${skin}"/>
<path d="M122 165 C118 100 160 78 200 78 C246 78 284 104 278 165 C260 128 230 118 200 120 C168 120 140 132 122 165Z" fill="${hair}"/>
${opts.beard ? `<path d="M128 190 C140 260 175 272 200 272 C225 272 260 260 272 190 C255 222 230 230 200 230 C170 230 145 222 128 190Z" fill="${hair}" opacity=".9"/>` : ""}
<ellipse cx="170" cy="180" rx="7" ry="8" fill="#2b211b"/><ellipse cx="230" cy="180" rx="7" ry="8" fill="#2b211b"/>
${opts.glasses ? `<g fill="none" stroke="#2b211b" stroke-width="5"><circle cx="170" cy="180" r="20"/><circle cx="230" cy="180" r="20"/><path d="M190 180h20"/></g>` : ""}
<path d="M178 222 Q200 238 222 222" stroke="#8a4b3a" stroke-width="6" fill="none" stroke-linecap="round"/>
</svg>`);
}
