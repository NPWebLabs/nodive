"""Tiny window manager for the test display: maps windows, focuses on click and publishes the active window."""
import sys, time
from Xlib import X, Xatom, display, error
d = display.Display(); r = d.screen().root; A = d.intern_atom
r.change_attributes(event_mask=X.SubstructureRedirectMask | X.SubstructureNotifyMask)
r.change_property(A('_NET_SUPPORTED'), Xatom.ATOM, 32, [A('_NET_ACTIVE_WINDOW'), A('_NET_CLIENT_LIST'), A('_NET_CLOSE_WINDOW')])
r.change_property(A('_NET_SUPPORTING_WM_CHECK'), Xatom.WINDOW, 32, [r.id])
clients = []; d.set_error_handler(lambda *a: None)
def publish(): r.change_property(A('_NET_CLIENT_LIST'), Xatom.WINDOW, 32, [w.id for w in clients])
def accepts(w):
    try: h = w.get_wm_hints(); return not (h and h.flags & 1 and not h.input)
    except Exception: return False
active = 0
def focus(w):
    global active
    if not accepts(w): return
    active = w.id
    w.set_input_focus(X.RevertToParent, X.CurrentTime); r.change_property(A('_NET_ACTIVE_WINDOW'), Xatom.WINDOW, 32, [w.id])
print('ready', flush=True)
while True:
    e = d.next_event()
    try:
        if e.type == X.MapRequest:
            w = e.window; w.map()
            if w not in clients: clients.append(w); w.grab_button(X.AnyButton, X.AnyModifier, True, X.ButtonPressMask, X.GrabModeSync, X.GrabModeAsync, X.NONE, X.NONE)
            publish(); focus(w)
        elif e.type == X.ConfigureRequest:
            m = e.value_mask; e.window.configure(**{k: getattr(e, k) for k, b in dict(x=1, y=2, width=4, height=8, border_width=16).items() if m & b})
        elif e.type in (X.UnmapNotify, X.DestroyNotify):
            if e.window.id in [c.id for c in clients]:
                clients = [c for c in clients if c.id != e.window.id]; publish()
                if active == e.window.id and clients: focus(clients[0])
        elif e.type == X.ButtonPress:
            focus(e.window); d.allow_events(X.ReplayPointer, e.time)
        elif e.type == X.ClientMessage and e.client_type == A('_NET_ACTIVE_WINDOW'):
            e.window.configure(stack_mode=X.Above); focus(e.window)
    except error.XError: pass
    d.flush()
