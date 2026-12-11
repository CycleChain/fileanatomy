// Source of Ops.class: javac --release 17 -g:none Ops.java
import java.util.function.IntUnaryOperator;

public class Ops {
  static long L = 1234567890123L;
  static double D = 0.125;

  static int table(int x) {
    switch (x) {
      case 1: return 10;
      case 2: return 20;
      case 3: return 30;
      default: return -1;
    }
  }

  static int lookup(int x) {
    switch (x) {
      case 7: return 1;
      case 1000: return 2;
      case -50000: return 3;
      default: return 0;
    }
  }

  static long wide(long a) {
    int v0 = 0, v1 = 1, v2 = 2, v3 = 3, v4 = 4, v5 = 5, v6 = 6, v7 = 7, v8 = 8, v9 = 9;
    long[] arr = new long[300];
    int[][] grid = new int[3][4];
    int x = v0 + v1 + v2 + v3 + v4 + v5 + v6 + v7 + v8 + v9 + grid[1][2];
    long big = 0;
    // more than 256 local slots forces wide loads and stores
    long p0 = 1, p1 = 2, p2 = 3, p3 = 4, p4 = 5, p5 = 6, p6 = 7, p7 = 8, p8 = 9, p9 = 10;
    long q0 = 1, q1 = 2, q2 = 3, q3 = 4, q4 = 5, q5 = 6, q6 = 7, q7 = 8, q8 = 9, q9 = 10;
    long r0 = 1, r1 = 2, r2 = 3, r3 = 4, r4 = 5, r5 = 6, r6 = 7, r7 = 8, r8 = 9, r9 = 10;
    long s0 = 1, s1 = 2, s2 = 3, s3 = 4, s4 = 5, s5 = 6, s6 = 7, s7 = 8, s8 = 9, s9 = 10;
    long t0 = 1, t1 = 2, t2 = 3, t3 = 4, t4 = 5, t5 = 6, t6 = 7, t7 = 8, t8 = 9, t9 = 10;
    long u0 = 1, u1 = 2, u2 = 3, u3 = 4, u4 = 5, u5 = 6, u6 = 7, u7 = 8, u8 = 9, u9 = 10;
    long w0 = 1, w1 = 2, w2 = 3, w3 = 4, w4 = 5, w5 = 6, w6 = 7, w7 = 8, w8 = 9, w9 = 10;
    long y0 = 1, y1 = 2, y2 = 3, y3 = 4, y4 = 5, y5 = 6, y6 = 7, y7 = 8, y8 = 9, y9 = 10;
    long z0 = 1, z1 = 2, z2 = 3, z3 = 4, z4 = 5, z5 = 6, z6 = 7, z7 = 8, z8 = 9, z9 = 10;
    long a0 = 1, a1 = 2, a2 = 3, a3 = 4, a4 = 5, a5 = 6, a6 = 7, a7 = 8, a8 = 9, a9 = 10;
    long b0 = 1, b1 = 2, b2 = 3, b3 = 4, b4 = 5, b5 = 6, b6 = 7, b7 = 8, b8 = 9, b9 = 10;
    long c0 = 1, c1 = 2, c2 = 3, c3 = 4, c4 = 5, c5 = 6, c6 = 7, c7 = 8, c8 = 9, c9 = 10;
    long d0 = 1, d1 = 2, d2 = 3, d3 = 4, d4 = 5, d5 = 6, d6 = 7, d7 = 8, d8 = 9, d9 = 10;
    int late = 5;
    late += 1000;
    big = p0 + q1 + r2 + s3 + t4 + u5 + w6 + y7 + z8 + a9 + b0 + c1 + d9 + late;
    arr[x] = big + L;
    return arr[x] + (long) (D * 2.0);
  }

  static String lambda(int k) {
    IntUnaryOperator f = v -> v * k + 1;
    Object o = "s" + f.applyAsInt(k);
    if (o instanceof String s && s.length() > 1) return s;
    synchronized (Ops.class) {
      return String.valueOf(o);
    }
  }

  float conv(float f, byte b, char c, short s) {
    double d = f;
    return (float) (d / 3.0) + (b ^ c) - (s >>> 2);
  }
}
