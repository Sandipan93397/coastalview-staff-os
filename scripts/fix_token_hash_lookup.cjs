const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const oldFind = `  findGuestPortalSessionByTokenHash(tokenHash: string): any {
    return this.data.guestPortalTokens.find(t => t.token_hash === tokenHash || (t as any).tokenHash === tokenHash) || null;
  }`;

const newFind = `  findGuestPortalSessionByTokenHash(tokenHash: string): any {
    return this.data.guestPortalTokens.find(t => 
      t.session_token_hash === tokenHash || 
      t.token_hash === tokenHash || 
      (t as any).tokenHash === tokenHash
    ) || null;
  }`;

content = content.replace(oldFind, newFind);

const oldCreate = `  createGuestPortalSession(session: any): any {
    this.data.guestPortalTokens.push(session);
    this.save();
    return session;
  }`;

const newCreate = `  createGuestPortalSession(session: any): any {
    const fullSession = {
      id: session.id || ("gps_" + crypto.randomUUID()),
      token_hash: session.session_token_hash || session.token_hash,
      session_token_hash: session.session_token_hash || session.token_hash,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...session
    };
    if (!this.data.guestPortalTokens) this.data.guestPortalTokens = [];
    this.data.guestPortalTokens.push(fullSession);
    this.save();
    return fullSession;
  }`;

content = content.replace(oldCreate, newCreate);

fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('Successfully updated session token hash search and creation in client.ts');
