const S = (p, vb = "0 0 16 16") => <svg viewBox={vb} aria-hidden="true">{p}</svg>;
const st = { fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" };
export const I = {
  back: S(<path d="M10 3 5 8l5 5" {...st} strokeWidth={1.7} />),
  outline: S(<path d="M2 3.5h9M5 8h9M5 12.5h9" {...st} strokeWidth={1.5} />),
  filmstrip: S(<g {...st}><rect x="3" y="1.5" width="10" height="5.5" rx="1" /><rect x="3" y="9" width="10" height="5.5" rx="1" /></g>),
  strips: S(<g {...st} strokeWidth={1.3}><rect x="1.5" y="2.5" width="5" height="3.5" rx=".8" /><rect x="1.5" y="10" width="3.2" height="3" rx=".6" /><rect x="6.4" y="10" width="3.2" height="3" rx=".6" /><rect x="11.3" y="10" width="3.2" height="3" rx=".6" /><path d="M8.5 4.25h6" /></g>),
  map: S(<g {...st} strokeWidth={1.3}><rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1" /><rect x="9" y="1.5" width="5.5" height="5.5" rx="1" /><rect x="1.5" y="9" width="5.5" height="5.5" rx="1" /><rect x="9" y="9" width="5.5" height="5.5" rx="1" /></g>),
  caret: S(<path d="M3.5 2 L7 5 L3.5 8" {...st} />, "0 0 10 10"),
  stack: S(<g {...st} strokeWidth={1.2}><rect x="1.5" y="4.5" width="8" height="8" rx="1.5" /><path d="M4.5 2.5h6a1.5 1.5 0 0 1 1.5 1.5v6" /></g>, "0 0 14 14"),
  play: S(<path d="M4.5 2.8v10.4L13 8z" fill="currentColor" />),
  comp: S(<g {...st}><path d="M8 1.8 14.2 8 8 14.2 1.8 8z" /><path d="M8 5.2 10.8 8 8 10.8 5.2 8z" /></g>),
  agenda: S(<g {...st} strokeWidth={1.3}><rect x="1.5" y="2" width="13" height="12" rx="1.5" /><rect x="4" y="5" width="3.5" height="2.5" rx=".4" /><rect x="8.5" y="5" width="3.5" height="2.5" rx=".4" /><rect x="6.2" y="9" width="3.5" height="2.5" rx=".4" /></g>),
  section: S(<g {...st} strokeWidth={1.3}><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M5 8h6" /></g>),
  plus: S(<path d="M8 3v10M3 8h10" {...st} strokeWidth={1.6} />),
  close: S(<path d="M4 4l8 8M12 4l-8 8" {...st} strokeWidth={1.6} />),
  panel: S(<g {...st} strokeWidth={1.3}><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><path d="M10 2.5v11" /></g>),
  grip: S(<g fill="currentColor"><circle cx="6" cy="4" r="1.1" /><circle cx="10" cy="4" r="1.1" /><circle cx="6" cy="8" r="1.1" /><circle cx="10" cy="8" r="1.1" /><circle cx="6" cy="12" r="1.1" /><circle cx="10" cy="12" r="1.1" /></g>),
  check: S(<path d="M3 8.5l3 3 7-7" {...st} strokeWidth={1.8} />),
  back: S(<path d="M10 3 5 8l5 5" {...st} strokeWidth={1.6} />),
  undo: S(<path d="M5.5 3.5 2.5 6.5l3 3M2.8 6.5h7a3.5 3.5 0 0 1 0 7H7" {...st} strokeWidth={1.5} />),
  redo: S(<path d="M10.5 3.5l3 3-3 3M13.2 6.5h-7a3.5 3.5 0 0 0 0 7H9" {...st} strokeWidth={1.5} />),
  sparkle: S(<path d="M8 1.5c.6 3.4 2.1 4.9 5.5 5.5-3.4.6-4.9 2.1-5.5 5.5-.6-3.4-2.1-4.9-5.5-5.5 3.4-.6 4.9-2.1 5.5-5.5z" fill="currentColor" />),
};
