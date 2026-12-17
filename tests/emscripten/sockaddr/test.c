// Emscripten's sockaddr reader and writer at every alignment of the address
// (MEMORY64 indexes the 32-bit heap view with a division, so a sockaddr_in at 2
// mod 4 read and wrote nothing).
#include <netinet/in.h>
#include <stdio.h>
#include <string.h>

void sockaddr_test_read(const void *sa, int len, char *out, int out_len);
void sockaddr_test_write(void *sa, const char *addr, int port);

static _Alignas(8) unsigned char heap[64];

static int check_read(int offset) {
  struct sockaddr_in sa = {.sin_family = AF_INET, .sin_port = htons(4242)};
  sa.sin_addr.s_addr = htonl(0x0a010203);
  memcpy(heap + offset, &sa, sizeof sa);
  char got[64];
  sockaddr_test_read(heap + offset, sizeof sa, got, sizeof got);
  int bad = strcmp(got, "10.1.2.3:4242") != 0;
  if (bad)
    printf("read at %d mod 4: got %s\n", offset % 4, got);
  return bad;
}

static int check_write(int offset) {
  struct sockaddr_in sa;
  memset(heap, 0xff, sizeof heap);
  sockaddr_test_write(heap + offset, "10.1.2.3", 4242);
  memcpy(&sa, heap + offset, sizeof sa);
  int bad = sa.sin_family != AF_INET || ntohs(sa.sin_port) != 4242 ||
            ntohl(sa.sin_addr.s_addr) != 0x0a010203;
  if (bad)
    printf("write at %d mod 4: got %08x\n", offset % 4,
           ntohl(sa.sin_addr.s_addr));
  return bad;
}

int main(void) {
  int bad = 0;
  for (int offset = 0; offset < 4; offset++)
    bad += check_read(offset) + check_write(offset);
  puts(bad ? "FAIL"
           : "ok: sockaddr_in read and written at all four alignments");
  return bad != 0;
}
