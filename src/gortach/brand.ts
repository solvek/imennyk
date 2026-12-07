// Logos in the bar of Gortach: Imennyk (docs/assets/imennyk-logo.svg) and predok.ai, inline so that no file is served.

export const IMENNYK_URL = "https://github.com/solvek/imennyk";
export const PREDOK_URL = "https://predok.ai";

/** The viewBox of the logo of Imennyk. */
const IMENNYK_VIEW = "60 144 904 793";

/** The drawing of the logo of Imennyk, as in docs/assets/imennyk-logo.svg: green, two squares over a bar. */
export const IMENNYK_LOGO = `<defs><linearGradient id="im" gradientUnits="userSpaceOnUse" x1="75" y1="0" x2="949" y2="0"><stop offset="0" stop-color="#155914"/><stop offset="1" stop-color="#3ca92c"/></linearGradient></defs><path fill="url(#im)" fill-rule="evenodd" d="M139 159H363A64 64 0 0 1 427 223V448A64 64 0 0 1 363 512H139A64 64 0 0 1 75 448V223A64 64 0 0 1 139 159ZM158 220H344A22 22 0 0 1 366 242V429A22 22 0 0 1 344 451H158A22 22 0 0 1 136 429V242A22 22 0 0 1 158 220ZM549 159H773A64 64 0 0 1 837 223V448A64 64 0 0 1 773 512H549A64 64 0 0 1 485 448V223A64 64 0 0 1 549 159ZM568 220H754A22 22 0 0 1 776 242V429A22 22 0 0 1 754 451H568A22 22 0 0 1 546 429V242A22 22 0 0 1 568 220ZM139 570H885A64 64 0 0 1 949 634V858A64 64 0 0 1 885 922H139A64 64 0 0 1 75 858V634A64 64 0 0 1 139 570ZM158 631H867A22 22 0 0 1 889 653V840A22 22 0 0 1 867 862H158A22 22 0 0 1 136 840V653A22 22 0 0 1 158 631Z"/>`;

export const IMENNYK_MARK = `<svg class="mark" xmlns="http://www.w3.org/2000/svg" viewBox="${IMENNYK_VIEW}" role="img" aria-label="Imennyk">${IMENNYK_LOGO}</svg>`;

export const PREDOK_MARK = `<svg class="mark" xmlns="http://www.w3.org/2000/svg" viewBox="190 95 960 915" role="img" aria-label="predok.ai">
<defs><linearGradient id="pk-lf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2f012"/><stop offset=".55" stop-color="#8fd42a"/><stop offset="1" stop-color="#24a63c"/></linearGradient><linearGradient id="pk-tk" gradientUnits="userSpaceOnUse" x1="420" y1="0" x2="920" y2="0"><stop offset="0" stop-color="#e3832f"/><stop offset=".5" stop-color="#ffc066"/><stop offset="1" stop-color="#e3832f"/></linearGradient></defs>
  <path d="M670 1000L438 1002C560 982 622 930 622 806C622 740 600 690 548 640C500 600 470 586 430 574C470 560 528 562 566 590C535 540 492 470 512 408C552 470 558 548 606 604C628 628 645 660 650 700C656 640 650 560 670 500Z" fill="url(#pk-tk)" stroke="url(#pk-tk)" stroke-width="3" stroke-linejoin="round"/>
  <path d="M670 1000L438 1002C560 982 622 930 622 806C622 740 600 690 548 640C500 600 470 586 430 574C470 560 528 562 566 590C535 540 492 470 512 408C552 470 558 548 606 604C628 628 645 660 650 700C656 640 650 560 670 500Z" fill="url(#pk-tk)" stroke="url(#pk-tk)" stroke-width="3" stroke-linejoin="round" transform="matrix(-1 0 0 1 1340 0)"/>
  <g transform="translate(670 362) rotate(0)">
  <path d="M0 0C88 -30.96 84 -159.96 0 -258-84 -159.96 -88 -30.96 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -232.2C44 -154.8 24 -64.5 0 -10.32" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="6.71" stroke-linecap="round"/></g>
  <g transform="translate(548 392) rotate(-29)">
  <path d="M0 0C68.2 -25.56 65.1 -132.06 0 -213-65.1 -132.06 -68.2 -25.56 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -191.7C34.1 -127.8 18.6 -53.25 0 -8.52" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5.54" stroke-linecap="round"/></g>
  <g transform="translate(455 492) rotate(-39)">
  <path d="M0 0C79.2 -27.84 75.6 -143.84 0 -232-75.6 -143.84 -79.2 -27.84 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -208.8C39.6 -139.2 21.6 -58 0 -9.28" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="6.03" stroke-linecap="round"/></g>
  <g transform="translate(400 548) rotate(-73)">
  <path d="M0 0C57.2 -25.08 54.6 -129.58 0 -209-54.6 -129.58 -57.2 -25.08 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -188.1C28.6 -125.4 15.6 -52.25 0 -8.36" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5.43" stroke-linecap="round"/></g>
  <g transform="translate(488 636) rotate(-112)">
  <path d="M0 0C52.8 -22.92 50.4 -118.42 0 -191-50.4 -118.42 -52.8 -22.92 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -171.9C26.4 -114.6 14.4 -47.75 0 -7.64" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5" stroke-linecap="round"/></g>
  <g transform="translate(632 520) rotate(-11)">
  <path d="M0 0C52.8 -18.96 50.4 -97.96 0 -158-50.4 -97.96 -52.8 -18.96 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -142.2C26.4 -94.8 14.4 -39.5 0 -6.32" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5" stroke-linecap="round"/></g>
  <g transform="translate(792 392) rotate(29)">
  <path d="M0 0C68.2 -25.56 65.1 -132.06 0 -213-65.1 -132.06 -68.2 -25.56 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -191.7C34.1 -127.8 18.6 -53.25 0 -8.52" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5.54" stroke-linecap="round"/></g>
  <g transform="translate(885 492) rotate(39)">
  <path d="M0 0C79.2 -27.84 75.6 -143.84 0 -232-75.6 -143.84 -79.2 -27.84 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -208.8C39.6 -139.2 21.6 -58 0 -9.28" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="6.03" stroke-linecap="round"/></g>
  <g transform="translate(940 548) rotate(73)">
  <path d="M0 0C57.2 -25.08 54.6 -129.58 0 -209-54.6 -129.58 -57.2 -25.08 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -188.1C28.6 -125.4 15.6 -52.25 0 -8.36" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5.43" stroke-linecap="round"/></g>
  <g transform="translate(852 636) rotate(112)">
  <path d="M0 0C52.8 -22.92 50.4 -118.42 0 -191-50.4 -118.42 -52.8 -22.92 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -171.9C26.4 -114.6 14.4 -47.75 0 -7.64" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5" stroke-linecap="round"/></g>
  <g transform="translate(708 520) rotate(11)">
  <path d="M0 0C52.8 -18.96 50.4 -97.96 0 -158-50.4 -97.96 -52.8 -18.96 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -142.2C26.4 -94.8 14.4 -39.5 0 -6.32" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5" stroke-linecap="round"/></g>
</svg>`;

/** The logo of Imennyk (docs/assets/imennyk-logo.svg) as the icon of every page, inside the page. */
export const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${IMENNYK_VIEW}">${IMENNYK_LOGO}</svg>`,
)}`;
