// Relocatable object for the wasm decoder tests:
// clang --target=wasm32 -O1 -c -fno-ident wasm-reloc.c -o wasm-reloc.o
extern int ext(int);
extern void fill(volatile char *);
int counter;
static const char msg[] = "hello";
int (*table[])(int) = { ext };

__attribute__((noinline)) int helper(int x) { return x * 3 + counter; }

int entry(int x) {
  volatile char buf[16];
  fill(buf);
  counter += helper(x);
  return ext(counter) + msg[x & 3] + table[0](x) + buf[x & 15];
}
