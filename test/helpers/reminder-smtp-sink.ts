import { createServer, type Socket } from 'node:net';

// Real local SMTP fixture. Only example.com recipients; never forwards mail.
export async function startReminderSmtpSink() {
  const messages = new Map<string, string[]>();
  const failOnce = new Set<string>();
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.setEncoding('utf8');
    socket.setTimeout(20_000, () => socket.destroy());
    socket.write('220 localhost test SMTP\r\n');
    let buffer = '', recipient = '';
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
          const message = body.join('\n');
          body = undefined;
          if (failOnce.delete(recipient)) { socket.write('451 Temporary failure\r\n'); continue; }
          const received = messages.get(recipient) ?? [];
          received.push(message); messages.set(recipient, received);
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
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('SMTP sink failed to bind');
  return { port: address.port, messages, failOnce, async close() {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  } };
}
