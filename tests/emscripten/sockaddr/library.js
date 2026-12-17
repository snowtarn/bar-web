// Calls Emscripten's sockaddr reader and writer directly, so that no socket (and no `ws`
// module under Node) is needed to reach them.
addToLibrary({
  sockaddr_test_read__sig: 'vpipi',
  sockaddr_test_read__deps: ['$readSockaddr', '$stringToUTF8'],
  sockaddr_test_read: (sa, len, out, outLen) => {
    const info = readSockaddr(sa, len);
    stringToUTF8(`${info.addr}:${info.port}`, out, outLen);
  },
  sockaddr_test_write__sig: 'vppi',
  sockaddr_test_write__deps: ['$writeSockaddr', '$UTF8ToString'],
  sockaddr_test_write: (sa, addr, port) => {
    writeSockaddr(sa, 2, UTF8ToString(addr), port);
  },
});
