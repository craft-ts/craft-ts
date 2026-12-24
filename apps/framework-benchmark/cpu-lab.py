# reads pids on stdin, prints "instructions cycles" of the process: proc_pid_rusage(RUSAGE_INFO_V4)
import ctypes,sys
lib=ctypes.CDLL('/usr/lib/libproc.dylib')
for line in sys.stdin:
    b=(ctypes.c_uint64*64)(); r=lib.proc_pid_rusage(int(line),4,ctypes.byref(b))
    print(-1 if r else b[2+29], -1 if r else b[2+30], flush=True)
