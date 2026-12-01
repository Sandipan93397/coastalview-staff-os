const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

// Update insertRoomItemCatalogue to normalize active and rate_paise
content = content.replace(
`  insertRoomItemCatalogue(item: any) {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    if (!this.data.roomItemCatalogue.some(i => i.id === item.id)) {
      this.data.roomItemCatalogue.push(item);
      this.save();
    }
  }`,
`  insertRoomItemCatalogue(item: any) {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    const normalized = {
      ...item,
      is_active: item.is_active !== undefined ? item.is_active : (item.active !== false),
      price_paise: item.price_paise ?? item.rate_paise ?? 0
    };
    if (!this.data.roomItemCatalogue.some(i => i.id === normalized.id)) {
      this.data.roomItemCatalogue.push(normalized);
      this.save();
    }
  }`
);

// Add getStayGuestsOrdered and session methods if missing
if (!content.includes('getStayGuestsOrdered(')) {
  const methods = `
  getStayGuestsOrdered(stayId: string): { leadGuest: GuestRecord | null; otherGuests: GuestRecord[]; allGuests: GuestRecord[] } {
    const occupants = (this.data.stayOccupants || []).filter(o => o.stay_id === stayId);
    const lead = occupants.find(o => o.role === "lead") || occupants[0];
    const leadGuest = lead ? (this.findGuestById(lead.guest_id) || null) : null;
    const others = occupants.filter(o => o !== lead).map(o => this.findGuestById(o.guest_id)).filter(Boolean) as GuestRecord[];
    const allGuests = occupants.map(o => this.findGuestById(o.guest_id)).filter(Boolean) as GuestRecord[];
    return { leadGuest, otherGuests: others, allGuests };
  }

  createGuestPortalSession(input: Omit<GuestPortalSessionRecord, "id" | "created_at" | "last_seen_at" | "revoked_at">): GuestPortalSessionRecord {
    if (!this.data.guestPortalSessions) this.data.guestPortalSessions = [];
    const now = new Date().toISOString();
    const session: GuestPortalSessionRecord = {
      id: "gps_" + crypto.randomUUID(),
      ...input,
      revoked_at: null,
      last_seen_at: now,
      created_at: now
    };
    this.data.guestPortalSessions.push(session);
    this.save();
    return session;
  }

  findGuestPortalSessionByTokenHash(tokenHash: string): GuestPortalSessionRecord | undefined {
    if (!this.data.guestPortalSessions) return undefined;
    return this.data.guestPortalSessions.find(s => s.session_token_hash === tokenHash);
  }

  findGuestPortalSessionById(id: string): GuestPortalSessionRecord | undefined {
    if (!this.data.guestPortalSessions) return undefined;
    return this.data.guestPortalSessions.find(s => s.id === id);
  }

  revokeGuestPortalSession(id: string): boolean {
    if (!this.data.guestPortalSessions) return false;
    const s = this.data.guestPortalSessions.find(s => s.id === id);
    if (!s) return false;
    s.revoked_at = new Date().toISOString();
    this.save();
    return true;
  }

  touchGuestPortalSession(id: string): void {
    if (!this.data.guestPortalSessions) return;
    const s = this.data.guestPortalSessions.find(s => s.id === id);
    if (s) {
      s.last_seen_at = new Date().toISOString();
      this.save();
    }
  }

  recordVerificationAttempt(attempt: Omit<VerificationAttemptRecord, "id" | "attempted_at"> & { attempted_at?: string }): VerificationAttemptRecord {
    if (!this.data.verificationAttempts) this.data.verificationAttempts = [];
    const rec: VerificationAttemptRecord = {
      id: "va_" + crypto.randomUUID(),
      ...attempt,
      attempted_at: attempt.attempted_at || new Date().toISOString()
    };
    this.data.verificationAttempts.push(rec);
    this.save();
    return rec;
  }

  getRecentVerificationAttempts(windowMinutes: number): VerificationAttemptRecord[] {
    if (!this.data.verificationAttempts) return [];
    const cutoff = Date.now() - windowMinutes * 60 * 1000;
    return this.data.verificationAttempts.filter(a => new Date(a.attempted_at).getTime() >= cutoff);
  }

  isRoomUnverifiedPaused(roomNumber: string): RoomUnverifiedLockRecord | undefined {
    if (!this.data.roomUnverifiedLocks) return undefined;
    return this.data.roomUnverifiedLocks.find(l => l.room_number === roomNumber && l.unlocked_at === null);
  }

  getLastRoomUnlockTime(roomNumber: string): number {
    if (!this.data.roomUnverifiedLocks) return 0;
    const unlocks = this.data.roomUnverifiedLocks
      .filter(l => l.room_number === roomNumber && l.unlocked_at !== null)
      .map(l => new Date(l.unlocked_at!).getTime());
    return unlocks.length > 0 ? Math.max(...unlocks) : 0;
  }

  pauseRoomUnverified(roomNumber: string, reason: string): RoomUnverifiedLockRecord {
    if (!this.data.roomUnverifiedLocks) this.data.roomUnverifiedLocks = [];
    const existing = this.isRoomUnverifiedPaused(roomNumber);
    if (existing) return existing;
    const lock: RoomUnverifiedLockRecord = {
      room_number: roomNumber,
      locked_at: new Date().toISOString(),
      reason,
      unlocked_at: null,
      unlocked_by: null
    };
    this.data.roomUnverifiedLocks.push(lock);
    this.save();
    return lock;
  }

  unlockRoomUnverified(roomNumber: string, staffName: string): boolean {
    if (!this.data.roomUnverifiedLocks) return false;
    const lock = this.isRoomUnverifiedPaused(roomNumber);
    if (!lock) return false;
    lock.unlocked_at = new Date().toISOString();
    lock.unlocked_by = staffName;
    this.save();
    return true;
  }

  getActivePausedRooms(): RoomUnverifiedLockRecord[] {
    if (!this.data.roomUnverifiedLocks) return [];
    return this.data.roomUnverifiedLocks.filter(l => l.unlocked_at === null);
  }
`;

  const lastDbExport = 'export const db = new MemoryDbClient(';
  const lastClosingBrace = content.lastIndexOf('}', content.lastIndexOf(lastDbExport));
  content = content.slice(0, lastClosingBrace) + '\n\n' + methods + '\n' + content.slice(lastClosingBrace);
}

fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('Successfully injected portal session methods and getStayGuestsOrdered');
