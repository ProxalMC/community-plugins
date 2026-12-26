'use strict';

const KEEP = 100;
const SHOWN_MS = 5000;
const ACTION_BAR = 2;
/** "<Steve> hi", "[MVP+] Steve: hi" or "Guild > [VIP] Steve [Admin]: hi". */
const WRITTEN = /^(?:<(\w{1,16})>|(?:[^:]* )?(\w{1,16})(?: \[[^\]:]*\])?:) (.+)$/;
/** What Hypixel puts before a colon where others have a name, in the answers to /who and /party list. */
const NO_PLAYERS = new Set(['ONLINE', 'Leader', 'Moderators', 'Members']);

/** Who wrote a line of chat and what, or null if it was not a player. */
function parse(line) {
  const [, inBrackets, beforeColon, text] = WRITTEN.exec(line) ?? [];
  const sender = inBrackets ?? beforeColon;
  // "To [MVP] Steve: hi" is what the player wrote themselves.
  return !sender || NO_PLAYERS.has(sender) || line.startsWith('To ') ? null : { sender, text };
}

/** Whether one of the words is in the text, but not as a part of a longer one. */
function mentions(text, words) {
  return words.map((word) => word.trim()).filter(Boolean).some((word) => (
    new RegExp(`(?<![\\p{L}\\p{N}_])${word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'iu').test(text)));
}

module.exports.default = class Mentions {
  // The newest last. Kept until the plugin is switched off or Proxal stops.
  seen = [];

  onEnable(api) {
    const { values } = api.config;
    let shownUntil = 0;
    let soundAt = 0;
    api.dashboard.show(this.seen);

    api.events.on('chat', ({ direction, message, position }) => {
      if (direction !== 's2c' || position === ACTION_BAR) return;
      const written = parse(message.replace(/§./g, '').trim());
      const me = api.client.username;
      if (!written || written.sender.toLowerCase() === me.toLowerCase() || !mentions(written.text, [me, ...values.words])) return;

      const time = Date.now();
      this.seen = [...this.seen, { time, ...written }].slice(-KEEP);
      api.dashboard.show(this.seen);
      shownUntil = time + SHOWN_MS;
      // Somebody who writes it ten times in a row is still only heard once a second.
      if (values.sound && time - soundAt >= 1000) {
        soundAt = time;
        api.ui.sound('random.orb');
      }
    });

    api.ui.actionbar(() => (values.actionbar && Date.now() < shownUntil ? `§e${this.seen.at(-1).sender} §7mentioned you` : null));

    api.commands.on('mentions', () => {
      const last = this.seen.slice(-10).map(({ time, sender, text }) => {
        const clock = new Date(time).toTimeString().slice(0, 5);
        return `§8${clock} §e${sender}§7: §f${text}`;
      });
      api.ui.chat(last.length ? [`${api.ui.prefix} §7Who mentioned you:`, ...last] : `${api.ui.prefix} §7Nobody mentioned you yet.`);
    });
  }
};
