// Builds the day's plan from content.json: products, texts, voice lines, theme, background, font, layout.
// Everything is picked from the date, so a re-run on the same day gives the same post,
// and each slot walks its list with its own step so the mix changes every day.
const at = (arr, k) => arr[((k % arr.length) + arr.length) % arr.length];
const fill = (s, p) => s.replaceAll('{name}', p.name).replaceAll('{badge}', p.badge).replaceAll('{ar}', p.ar);

export function makePlan(dateStr, cfg) {
  const day = Math.floor(Date.parse(dateStr + 'T00:00:00Z') / 86400000);
  const P = cfg.products;
  const imgProd = at(P, day), reelProd = at(P, day + 1);
  const c = Math.floor(day / 2); // per-product counter: each product comes back every 2 days
  const R = cfg.reel, PO = cfg.poster, C = cfg.captions;
  const T = cfg.themes, B = cfg.backgrounds, F = cfg.fonts;

  const caption = (prod, kind, k) => [
    at(C.openers[prod][kind], k),
    at(C.prices, k + (kind === 'reel' ? 1 : 0)),
    at(C.trust, k * 2 + 1),
    at(C.ctas, k + 2),
    C.hashtags + ' ' + cfg.productInfo[prod].tags
  ].join('\n\n');

  // ---- image
  const ip = cfg.productInfo[imgProd];
  const image = {
    product: imgProd,
    layout: at(cfg.layouts, day),
    theme: at(T, day * 5),
    bg: at(B, day),
    font: at(F, day),
    text: {
      tagline: at(PO.taglines[imgProd], c),
      chip: at(PO.chips, day),
      ribbon: at(PO.ribbons, c),
      kicker: at(PO.kickers, day + 1),
      arabic: at(PO.arabic, c + 1)
    },
    info: ip,
    caption: caption(imgProd, 'image', c)
  };

  // ---- reel: 7 scenes, each with screen text and the voice line read over it
  const rp = cfg.productInfo[reelProd];
  const hook = at(R.hooks[reelProd], c * 3);
  const rev = at(R.reveals, c + day);
  const brand = at(R.brands, c * 3 + 1);
  const price = at(R.prices, c);
  const feat = at(R.feats[reelProd], c + 1);
  const trust = at(R.trust, c * 3 + 2);
  const cta = at(R.ctas, c + 3);
  const reel = {
    product: reelProd,
    theme: at(T, day * 5 + 6),
    bg: at(B, day + 3),
    font: at(F, day + 2),
    transition: at(cfg.transitions, day),
    info: rp,
    screen: {
      hook: hook[0], reveal: rev[0], brand: fill(brand[0], rp), priceTitle: price[0],
      trust: trust[0], cta: cta[0], closing: cta[2]
    },
    voice: [hook[1], rev[1], fill(brand[1], rp), price[1], feat, trust[1], cta[1]],
    musicSeed: day,
    caption: caption(reelProd, 'reel', c)
  };
  return { date: dateStr, day, image, reel };
}
