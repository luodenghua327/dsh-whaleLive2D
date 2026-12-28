// Windows desktop companion. Compiled locally with the system .NET Framework.
// No hooks, window titles, screen capture, input injection or focus changes.
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class WindowFocus {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct MonitorInfo {
        public int Size;
        public Rect Bounds, Work;
        public uint Flags;
    }
    [StructLayout(LayoutKind.Sequential)] struct GuiInfo {
        public int Size;
        public uint Flags;
        public IntPtr Active, Focus, Capture, Menu, Move, Caret;
        public Rect CaretBounds;
    }
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr win, out uint pid);
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint tid, ref GuiInfo info);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr win, out Rect r);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr win);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr win);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr win);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr win, StringBuilder name, int len);
    [DllImport("user32.dll", EntryPoint="GetWindowLongW")] static extern int GetWindowLong(IntPtr win, int index);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr win, uint flags);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr win, int attr, out Rect r, int size);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr win, int attr, out int n, int size);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr win, IntPtr after, int x, int y, int w, int h, uint flags);

    const int Moving = 1, Zoomed = 2, Full = 4;
    const uint NoSize = 1, NoZOrder = 4, NoActivate = 16, NoOwnerZOrder = 512, Async = 16384;
    static uint owner;
    static IntPtr lastMoved;
    static int lastMoveAt, lastRequestedTop;
    static readonly AutoResetEvent wake = new AutoResetEvent(false);
    static string command;
    static int pendingRelease;

    // Only after the pet got WM_MOUSEACTIVATE without a button down. The release can
    // happen outside its window. Check the physical primary button, never the keyboard.
    static bool WaitForPrimaryRelease() {
        int ticket = Volatile.Read(ref pendingRelease);
        if (ticket == 0) return false;
        int button = GetSystemMetrics(23) == 0 ? 1 : 2; // SM_SWAPBUTTON
        if ((GetAsyncKeyState(button) & 0x8000) != 0) return true;
        if (Interlocked.CompareExchange(ref pendingRelease, 0, ticket) == ticket)
            Console.WriteLine("release " + ticket);
        return false;
    }

    // The foreground report contains a sample number and geometry only.
    struct Snapshot {
        public IntPtr Window;
        public uint Pid;
        public Rect Outer, Frame, Monitor;
        public int Flags;
        public bool CanCheckMove;
    }
    static Snapshot Read() {
        Snapshot s = new Snapshot();
        IntPtr hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero || hwnd == GetShellWindow()) return s;
        uint pid;
        uint tid = GetWindowThreadProcessId(hwnd, out pid);
        if (pid == owner) { s.Pid = owner; return s; } // Pet or its own menu.
        if (tid == 0 || !IsWindowVisible(hwnd) || IsIconic(hwnd)) return s;
        const int Child = 0x40000000, Tool = 0x80, NoFocus = 0x08000000;
        if ((GetWindowLong(hwnd, -16) & Child) != 0 || (GetWindowLong(hwnd, -20) & (Tool | NoFocus)) != 0) return s;
        var name = new StringBuilder(128);
        if (GetClassName(hwnd, name, name.Capacity) <= 0) return s;
        switch (name.ToString()) {
            case "WorkerW": case "Progman": case "Shell_TrayWnd": case "Shell_SecondaryTrayWnd":
            case "MultitaskingViewFrame": case "XamlExplorerHostIslandWindow": case "Windows.UI.Core.CoreWindow":
            case "TaskSwitcherWnd": case "#32768": case "tooltips_class32": return s;
        }
        int cloaked;
        if (DwmGetWindowAttribute(hwnd, 14, out cloaked, 4) == 0 && cloaked != 0) return s;
        Rect outer, frame;
        if (!GetWindowRect(hwnd, out outer)) return s;
        if (DwmGetWindowAttribute(hwnd, 9, out frame, 16) != 0) frame = outer;
        if (frame.Right - frame.Left < 80 || frame.Bottom - frame.Top < 48) return s;
        var monitor = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
        if (!GetMonitorInfo(MonitorFromWindow(hwnd, 0), ref monitor)) return s;
        Rect b = monitor.Bounds;
        var gui = new GuiInfo { Size = Marshal.SizeOf(typeof(GuiInfo)) };
        // Missing GUI state is not a drag. Keep a valid edge when there is room,
        // but decline repositioning and let the pet return home if it cannot fit.
        s.CanCheckMove = GetGUIThreadInfo(tid, ref gui);
        if (s.CanCheckMove && (gui.Flags & 2) != 0) s.Flags |= Moving;
        if (IsZoomed(hwnd)) s.Flags |= Zoomed;
        if (frame.Left <= b.Left + 2 && frame.Right >= b.Right - 2 &&
            frame.Top <= b.Top + 2 && frame.Bottom >= b.Bottom - 2) s.Flags |= Full;
        s.Window = hwnd;
        s.Pid = pid;
        s.Outer = outer;
        s.Frame = frame;
        s.Monitor = b;
        return s;
    }

    static void MakeRoom(Snapshot s, int serial, string request) {
        string[] parts = request.Split(' ');
        int id, space;
        if (parts.Length != 2 || !int.TryParse(parts[0], out id) || id != serial ||
            !int.TryParse(parts[1], out space) || !s.CanCheckMove || s.Window == IntPtr.Zero || s.Flags != 0) return;
        if (space < 1 || space > s.Monitor.Bottom - s.Monitor.Top - 48) return;
        int delta = s.Monitor.Top + space - s.Frame.Top;
        if (delta <= 0 || !s.Equals(Read()) || GetForegroundWindow() != s.Window) return;
        // Do not fight an application that immediately snaps itself back.
        // Allow a second, taller reveal if the first request succeeded and stayed put.
        if (s.Window == lastMoved && s.Frame.Top != lastRequestedTop &&
            unchecked((uint)(Environment.TickCount - lastMoveAt)) < 600) return;
        lastMoved = s.Window;
        lastMoveAt = Environment.TickCount;
        lastRequestedTop = s.Frame.Top + delta;
        // SWP_NOSIZE, not a round-trip of the old dimensions. Keep the raw x coordinate,
        // even if the invisible resize border overlaps another monitor.
        SetWindowPos(s.Window, IntPtr.Zero, s.Outer.Left, s.Outer.Top + delta, 0, 0,
                     NoSize | NoZOrder | NoActivate | NoOwnerZOrder | Async);
    }

    static void Watch() {
        int serial = 0, hot = 0;
        Snapshot previous = new Snapshot();
        for (;;) {
            var s = Read();
            if ((s.Flags & Moving) != 0) lastMoved = IntPtr.Zero;
            if (serial == 0 || !s.Equals(previous)) {
                previous = s;
                serial++;
                hot = 12;
                if (s.Window == IntPtr.Zero) Console.WriteLine(s.Pid == owner ? "self" : "none");
                else Console.WriteLine("{0} {1} {2} {3} {4} {5} {6} {7} {8} {9}", serial,
                    s.Frame.Left, s.Frame.Top, s.Frame.Right, s.Frame.Bottom,
                    s.Monitor.Left, s.Monitor.Top, s.Monitor.Right, s.Monitor.Bottom, s.Flags);
            }
            string request = Interlocked.Exchange(ref command, null);
            if (request != null) MakeRoom(s, serial, request);
            bool held = WaitForPrimaryRelease();
            wake.WaitOne(held ? 10 : hot > 0 ? 15 : 70);
            if (hot > 0) hot--;
        }
    }

    public static int Main(string[] args) {
        if (args.Length != 1 || !uint.TryParse(args[0], out owner) || owner == 0) return 1;
        if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) return 2;
        var thread = new Thread(Watch) { IsBackground = true };
        thread.Start();
        string line;
        while ((line = Console.ReadLine()) != null) {
            int ticket;
            if (line.StartsWith("press ", StringComparison.Ordinal) &&
                int.TryParse(line.Substring(6), out ticket) && ticket >= 0) {
                Interlocked.Exchange(ref pendingRelease, ticket);
            } else {
                Interlocked.Exchange(ref command, line);
            }
            wake.Set();
        }
        // Closing the parent's pipe also ends this worker after a crash.
        return 0;
    }
}

