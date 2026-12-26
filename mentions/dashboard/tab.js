/* Everybody who mentioned the player, the newest at the bottom. */

export default ({ root, element, line }) => {
  root.classList.add('feed');
  return (seen) => root.replaceChildren(...(seen ?? []).map(({ time, sender, text }) => (
    line(time, element('span', 'text', `${sender}: ${text}`)))));
};
