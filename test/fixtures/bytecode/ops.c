// Source of ops.wasm: clang --target=wasm32 -O2 -nostdlib -msimd128 -mbulk-memory -mnontrapping-fptoint -msign-ext -c ops.c -o ops.wasm
#include <wasm_simd128.h>
typedef int (*fp)(int);
extern int ext(int);
int sq(int x) { return x * x; }
int sw(int x) {
  switch (x) {
  case 0: return 10;
  case 1: return 22;
  case 2: return 37;
  case 3: return ext(4);
  default: return -1;
  }
}
int ind(fp f, int x) { return f(x) + 1; }
long long big(long long x) { return x * 1234567890123LL + (long long)(double)x; }
double dd(double x) { return x * 0.75 + 3.5; }
int sat(float f) { return (int)f; }
int sx(int x) { return (signed char)x + (short)x; }
void cpy(char *d, const char *s, unsigned n) {
  __builtin_memcpy(d, s, n);
  __builtin_memset(d + n, 7, n);
}
int loop(int n) {
  int s = 0;
  for (int i = 0; i < n; i++) s += i * 3;
  return s;
}
v128_t vec(v128_t a, v128_t b) {
  v128_t c = wasm_i32x4_add(a, b);
  c = wasm_i8x16_shuffle(c, a, 0, 17, 2, 19, 4, 21, 6, 23, 8, 25, 10, 27, 12, 29, 14, 31);
  c = wasm_f32x4_mul(c, wasm_f32x4_splat(2.5f));
  return wasm_i32x4_replace_lane(c, 2, wasm_i32x4_extract_lane(a, 1));
}
float lane(const float *p, v128_t v) {
  v = wasm_v128_load32_lane(p, v, 3);
  return wasm_f32x4_extract_lane(v, 3) + wasm_f32x4_extract_lane(wasm_v128_load(p + 4), 0);
}
int sel(int a, int b, int c) { return c ? a : b; }
