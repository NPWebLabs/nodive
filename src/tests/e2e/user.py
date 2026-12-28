"""Plays the part of the person at the computer: real pointer and key events from another process."""
import sys, time
from Xlib import X, XK, display
from Xlib.ext import xtest
d = display.Display(); a = sys.argv
if a[1] == 'move':
    for i in range(12): xtest.fake_input(d, X.MotionNotify, x=int(a[2]) + i * 9, y=int(a[3])); d.sync(); time.sleep(.01)
elif a[1] == 'click':
    xtest.fake_input(d, X.MotionNotify, x=int(a[2]), y=int(a[3])); d.sync(); time.sleep(.05)
    for t in (X.ButtonPress, X.ButtonRelease): xtest.fake_input(d, t, 1); d.sync(); time.sleep(.03)
elif a[1] == 'esc2':
    k = d.keysym_to_keycode(XK.XK_Escape)
    for _ in range(2):
        for t in (X.KeyPress, X.KeyRelease): xtest.fake_input(d, t, k); d.sync(); time.sleep(.04)
