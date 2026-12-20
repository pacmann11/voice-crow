// What the shop sells (owner 19–20.12: «за деньги других персонажей… фановыми должны быть», «а как суперсилу кар
// покупать?», then «да, всё релизь»): «КАР» is free once per flight everywhere; «КАР» without limits and the characters
// are bought in the iPhone app (StoreKit; the App Store gives the prices in the player's own currency — PRICE below is
// only for the ?shop preview in a browser, where purchases are pretended and nothing is paid).
export const CHARS = ['crow', 'goose', 'penguin', 'hen', 'rocker', 'pigeon', 'owl', 'gold'];
export const PRICE = {
  kar: { ru: '149 ₽', en: '$1.99' },
  char: { ru: '149 ₽', en: '$1.99' },
  gold: { ru: '299 ₽', en: '$3.99' },
  flock: { ru: '499 ₽', en: '$5.99', was: { ru: '1342 ₽', en: '$17.92' } },     // was: the items one by one
};
export const priceOf = (id) => PRICE[id] || PRICE.char;
// everything on sale, and its App Store product id (bought once, kept forever)
export const ITEMS = ['kar', ...CHARS.slice(1), 'flock'];
export const PRODUCT = (id) => `com.voicecrow.game.${id === 'kar' || id === 'flock' ? id : 'char.' + id}`;
export const ITEM_OF = (pid) => ITEMS.find((id) => PRODUCT(id) === pid);
// «Вся стая» gives every character and «КАР» without limits
export const owns = (save, id) => id === 'crow' || (save.owned || []).includes(id) || (id !== 'flock' && (save.owned || []).includes('flock'));
export function grant(save, id) {
  save.owned = [...new Set([...(save.owned || []), id])];
}
