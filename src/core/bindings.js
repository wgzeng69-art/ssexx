// Rebindable keyboard actions. Each action has two key slots; players can
// change them on the Controls screen. Gamepad buttons are fixed per action.
export const ACTIONS = [
  { id: 'throttle', label: 'Accelerate', keys: ['KeyW', 'ArrowUp'], pad: 'RT' },
  { id: 'brake', label: 'Brake / Reverse', keys: ['KeyS', 'ArrowDown'], pad: 'LT' },
  { id: 'left', label: 'Steer left', keys: ['KeyA', 'ArrowLeft'], pad: 'Left stick' },
  { id: 'right', label: 'Steer right', keys: ['KeyD', 'ArrowRight'], pad: 'Left stick' },
  { id: 'handbrake', label: 'Handbrake · Jump on foot', keys: ['Space', ''], pad: 'A' },
  { id: 'nitro', label: 'Nitro boost', keys: ['KeyN', ''], pad: 'B', gp: 'GP_B' },
  { id: 'shiftUp', label: 'Shift up · Sprint on foot', keys: ['ShiftLeft', 'ShiftRight'], pad: 'RB', gp: 'GP_RB' },
  { id: 'shiftDown', label: 'Shift down', keys: ['ControlLeft', 'ControlRight'], pad: 'LB', gp: 'GP_LB' },
  { id: 'enterExit', label: 'Interact: get in / out, steal, buy, talk, shop, sit', keys: ['KeyE', ''], pad: 'X', gp: 'GP_X' },
  { id: 'punch', label: 'Punch / shove (on foot)', keys: ['KeyQ', ''], pad: 'LB', gp: 'GP_LB' },
  { id: 'autopilot', label: 'Autopilot to GPS destination', keys: ['KeyT', ''], pad: '—' },
  { id: 'horn', label: 'Horn', keys: ['KeyH', ''], pad: 'Left stick press', gp: 'GP_LS' },
  { id: 'flash', label: 'Flash headlights', keys: ['KeyJ', ''], pad: 'D-pad down', gp: 'GP_DOWN' },
  { id: 'lights', label: 'Headlights mode', keys: ['KeyL', ''], pad: 'D-pad up', gp: 'GP_UP' },
  { id: 'lookBack', label: 'Look behind (hold)', keys: ['KeyB', ''], pad: 'Right stick press', gp: 'GP_RS' },
  { id: 'camera', label: 'Change camera', keys: ['KeyC', ''], pad: 'Back', gp: 'GP_BACK' },
  { id: 'reset', label: 'Reset car · Call car on foot', keys: ['KeyR', ''], pad: 'Y', gp: 'GP_Y' },
  { id: 'rewind', label: 'Rewind (hold)', keys: ['KeyZ', ''], pad: 'D-pad left', gp: 'GP_LEFT' },
  { id: 'photo', label: 'Photo mode', keys: ['KeyV', ''], pad: 'D-pad right', gp: 'GP_RIGHT' },
  { id: 'music', label: 'Music on / off', keys: ['KeyM', ''], pad: '—' },
  { id: 'fullscreen', label: 'Fullscreen', keys: ['KeyF', ''], pad: '—' },
  { id: 'pause', label: 'Pause', keys: ['Escape', 'KeyP'], pad: 'Start', gp: 'GP_START' },
];

export function keyName(code) {
  if (!code) return '—';
  const m = { Space: 'Space', ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl', Escape: 'Esc',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Enter: 'Enter', Tab: 'Tab', Backspace: '⌫', AltLeft: 'L-Alt', AltRight: 'R-Alt' };
  if (m[code]) return m[code];
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
}

export class Bindings {
  constructor(getSettings) { this.getSettings = getSettings; }
  _map() { const s = this.getSettings(); return s.keys || (s.keys = {}); }
  def(id) { return ACTIONS.find((a) => a.id === id); }
  slots(id) { return this._map()[id] || this.def(id).keys; }
  codes(id) { return this.slots(id).filter(Boolean); }
  set(id, slot, code) {
    const map = this._map();
    // a key can only drive one action: clear it from any other slot
    for (const a of ACTIONS) {
      const cur = [...this.slots(a.id)];
      let changed = false;
      cur.forEach((c, i) => { if (c === code && !(a.id === id && i === slot)) { cur[i] = ''; changed = true; } });
      if (changed) map[a.id] = cur;
    }
    const cur = [...this.slots(id)];
    cur[slot] = code;
    map[id] = cur;
  }
  resetAll() { const s = this.getSettings(); s.keys = {}; }
}
