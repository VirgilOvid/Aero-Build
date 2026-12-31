# Exercise only the mini window in a disposable Windows Actions VM.
import ctypes as ct
from ctypes import wintypes as wt
import os, sys, time, math
assert os.environ.get("GITHUB_ACTIONS") == "true"
user = ct.WinDLL("user32", use_last_error=True)
user.SetThreadDpiAwarenessContext(ct.c_void_p(-4))
hwnd = wt.HWND(int(sys.argv[1]))
pid = wt.DWORD()
user.GetWindowThreadProcessId(hwnd, ct.byref(pid))
assert pid.value == int(sys.argv[2])
box = wt.RECT()
assert user.GetClientRect(hwnd,ct.byref(box))
origin = wt.POINT()
assert user.ClientToScreen(hwnd,ct.byref(origin))
gripX,gripY,width,height = map(float,sys.argv[3:7])
dx,dy = map(int,sys.argv[7:9])
edge = sys.argv[9]=="corner"
x=origin.x + (box.right-3 if edge else round(gripX*box.right/width))
y=origin.y + (box.bottom-3 if edge else round(gripY*box.bottom/height))
user.WindowFromPoint.argtypes=[wt.POINT]
user.WindowFromPoint.restype=wt.HWND
if edge:
    bounds=wt.RECT()
    assert user.GetWindowRect(hwnd,ct.byref(bounds))
    def hit(x,y):
        return user.SendMessageW(hwnd,0x84,0,((y&0xffff)<<16)|(x&0xffff))
    hitmap=[(i,hit(bounds.right-i,bounds.bottom-i)) for i in range(1,20)]
    print('corner hit map',hitmap,'outer',bounds.right,bounds.bottom,'client',origin.x+box.right,origin.y+box.bottom,flush=True)
    found=[i for i,v in hitmap if v==17] # HTBOTTOMRIGHT
    assert found,"No native resize corner"
    inset=found[len(found)//2]
    x,y=bounds.right-inset,bounds.bottom-inset
point = wt.POINT(x,y)
child = wt.HWND(user.WindowFromPoint(point))
assert child.value==hwnd.value or user.IsChild(hwnd,child), "Aero not under cursor"
result=user.SendMessageW(hwnd,0x84,0,((y&0xffff)<<16)|(x&0xffff)) # WM_NCHITTEST
print('native hit test',result,'at',x,y,'size',box.right,box.bottom,flush=True)
assert 0<x+dx<user.GetSystemMetrics(0) and 0<y+dy<user.GetSystemMetrics(1)
assert user.SetCursorPos(x,y)
time.sleep(.2)
user.mouse_event(2,0,0,0,0)
try:
    for i in range(1,51):
        # Multiple native moves before releasing, as with a physical mouse.
        assert user.SetCursorPos(x+round(dx*i/50), y+round(dy*i/50))
        time.sleep(.012)
finally:
    user.mouse_event(4,0,0,0,0)
time.sleep(.35)

after=wt.RECT()
user.GetClientRect(hwnd,ct.byref(after))
print("physical size before and after",box.right,box.bottom,after.right,after.bottom,flush=True)
if not edge:
    assert (after.right,after.bottom)==(box.right,box.bottom)
