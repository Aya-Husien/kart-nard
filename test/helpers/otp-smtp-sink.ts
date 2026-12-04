import { createServer, type Socket } from 'node:net';

// Real loopback SMTP protocol, not a mock of MailService or the queue.
// Never forwards mail; all messages remain in this test process only.
export async function startOtpSmtpSink() {
  const messages = new Map<string, string[]>();
  const attempts = new Map<string, number>();
  const failOnce = new Set<string>();
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.setEncoding('utf8');
    socket.setTimeout(20_000, () => socket.destroy());
    socket.write('220 localhost test SMTP\r\n');
    let buffer = '';
    let recipient = '';
    let body: string[] | undefined;
    socket.on('data', (chunk: Buffer | string) => {
      buffer += chunk.toString();
      if (buffer.length > 65_536) { socket.destroy(); return; }
      let boundary: number;
      while ((boundary = buffer.indexOf('\r\n')) !== -1) {
        const line = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        if (body) {
          if (line !== '.') { body.push(line); continue; }
          const match = body.join('\n').match(/Your verification code is (\d{6})\./);
          body = undefined;
          attempts.set(recipient, (attempts.get(recipient) ?? 0) + 1);
          if (failOnce.delete(recipient)) { socket.write('451 Temporary test failure\r\n'); continue; }
          if (!match?.[1]) { socket.write('554 Missing OTP in test message\r\n'); continue; }
          const codes = messages.get(recipient) ?? [];
          codes.push(match[1]);
          messages.set(recipient, codes);
          socket.write('250 Message accepted\r\n');
        } else if (/^(EHLO|HELO) /i.test(line)) socket.write('250 localhost\r\n');
        else if (/^MAIL FROM:/i.test(line)) { recipient = ''; socket.write('250 OK\r\n'); }
        else if (/^RCPT TO:/i.test(line)) {
          recipient = line.match(/<([^>]+)>/)?.[1] ?? '';
          socket.write(recipient.endsWith('@example.com') ? '250 OK\r\n' : '550 Test recipients only\r\n');
        } else if (line === 'DATA' && recipient.endsWith('@example.com')) { body = []; socket.write('354 End with dot\r\n'); }
        else if (line === 'QUIT') socket.end('221 Bye\r\n');
        else if (line === 'RSET' || line === 'NOOP') { recipient = ''; socket.write('250 OK\r\n'); }
        else socket.write('500 Unsupported test command\r\n');
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('SMTP sink failed to bind');
  return {
    port: address.port, messages, attempts, failOnce,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    },
  };
}
