static volatile int sink;
__attribute__((noinline)) int mix(int a, int b) {
  int s = 0;
  for (int i = 0; i < a; i++) s += (i * b) ^ (s >> 3);
  return s + a * 7;
}
__attribute__((noinline)) long sum(const int *v, long n) {
  long s = 0;
  for (long i = 0; i < n; i++) s += v[i] > 0 ? v[i] : -v[i];
  return s;
}
static const int data[8] = {3, -1, 4, -1, 5, -9, 2, -6};
int start(void) {
  sink = mix(9, 3);
  sink += (int)sum(data, 8);
  return sink;
}
