import { timingSafeEqual } from "node:crypto";
import { applyDueWeeks } from "@/lib/planning";
import { getPointageRules } from "@/lib/pointage-rules";
import { pairedMinutes, fmtMins } from "@/lib/punch-time";
import { currentStaff, verifyLogin, verifyPassword, hashPassword, passwordProblem, closeSessionsOf, clientAddress, sameOrigin } from "@/lib/espace";
import { ApolloServer } from '@apollo/server';
import { startServerAndCreateNextHandler } from '@as-integrations/next';
import { NextRequest } from 'next/server';
import createPool from '@/lib/db';
import { GraphQLError } from 'graphql';
import { OPERATION_MODULES, getModule } from '@/lib/modules';
import { getInstallationId, installModuleFile, isAnyModuleActive, listLicenses, listModules, removeLicense } from '@/lib/module-store';
const pool = createPool();

const typeDefs = `#graphql
  type User {
    id: ID!
    permissions: String
    username: String
    role: String
    status: String
    zktime_id: Int
    departement: String
    email: String
    phone: String
    cin: String
    cnss: String
    base_salary: Float
    photo: String
    cin_photo_front: String
    cin_photo_back: String
    is_blocked: Boolean
    nbmonth: Int
    is_coupure: Boolean
    is_fixed: Boolean
    full_name: String
  }

  type Attendance {
    id: ID!
    zktime_id: Int
    username: String
    device_time: String
    user_id: Int
    created_at: String
  }

  type PersonnelStatus {
    user: User!
    attendance: Attendance
    clockIn: String
    clockOut: String
    state: String!
    shift: String
    lastPunch: String
    workedHours: String
    delay: String
    infraction: Float
    remarque: String
    is_blocked: Boolean
    schedule: UserSchedule
    p1_in: String
    p1_out: String
    p2_in: String
    p2_out: String
    absentDaysCount: Float
    daysLateCount: Float
    "Au travail en ce moment : aujourd'hui, la dernière empreinte est une entrée."
    atWork: Boolean
    "Toutes les empreintes du jour, dans l'ordre."
    punches: [String]
  }

  type AttendanceRecord {
    date: String
    clockIn: String
    clockOut: String
    raw_punches: [String]
    shift: String
    hours: Float
  }

  type UserSchedule {
    user_id: ID!
    username: String
    dim: String
    lun: String
    mar: String
    mer: String
    jeu: String
    ven: String
    sam: String
    dim_in: String
    dim_out: String
    lun_in: String
    lun_out: String
    mar_in: String
    mar_out: String
    mer_in: String
    mer_out: String
    jeu_in: String
    jeu_out: String
    ven_in: String
    ven_out: String
    sam_in: String
    sam_out: String
    departement: String
    photo: String
    is_coupure: Boolean
    p1_in: String
    p1_out: String
    p2_in: String
    p2_out: String
    is_fixed: Boolean
    fixed_in: String
    fixed_out: String
  }

  input ScheduleInput {
    dim: String
    lun: String
    mar: String
    mer: String
    jeu: String
    ven: String
    sam: String
    dim_in: String
    dim_out: String
    lun_in: String
    lun_out: String
    mar_in: String
    mar_out: String
    mer_in: String
    mer_out: String
    jeu_in: String
    jeu_out: String
    ven_in: String
    ven_out: String
    sam_in: String
    sam_out: String
    is_coupure: Boolean
    p1_in: String
    p1_out: String
    p2_in: String
    p2_out: String
    is_fixed: Boolean
    fixed_in: String
    fixed_out: String
  }

  type Advance {
    id: ID!
    montant: Float
    username: String
    user_id: ID
    date: String
    month: String
    motif: String
    statut: String
  }

  type Retard {
    id: ID!
    user_id: ID
    username: String
    date: String
    reason: String
  }

  type Absent {
    id: ID!
    user_id: ID
    username: String
    date: String
    type: String
    reason: String
  }

  type Notification {
    id: ID!
    type: String!
    title: String!
    message: String!
    timestamp: String!
    read: Boolean!
    user_id: ID
    userDone: String
    url: String
  }

  input UserInput {
    username: String!
    email: String
    phone: String
    cin: String
    cnss: String
    departement: String
    role: String
    zktime_id: Int
    status: String
    base_salary: Float
    photo: String
    is_blocked: Boolean
    permissions: String
    nbmonth: Int
    is_coupure: Boolean
    is_fixed: Boolean
  }

  type Extra {
    id: ID!
    user_id: ID
    username: String
    montant: Float
    date_extra: String
    motif: String
  }

  type Doublage {
    id: ID!
    user_id: ID
    username: String
    montant: Float
    date: String
  }

  type PayrollRecord {
    id: ID!
    user_id: ID
    username: String
    date: String
    present: Float
    acompte: Float
    extra: Float
    prime: Float
    infraction: Float
    doublage: Float
    mise_a_pied: Float
    retard: Int
    remarque: String
    clock_in: String
    clock_out: String
    updated: Boolean
    p1_in: String
    p1_out: String
    p2_in: String
    p2_out: String
    paid: Boolean
    salaire_net: Float
    log: String
    block: Boolean
    auto_infraction: Float
    "Toutes les empreintes du jour, dans l'ordre : « 06:42,16:39,23:39,23:46 »."
    punches: String
  }

  type PayrollLogEntry {
    userId: ID
    username: String
    date: String
    ts: String
    manager: String
    action: String
  }

  type PerformanceStats {
    user: User!
    totalHours: Float
    daysWorked: Float
    avgHoursPerDay: Float
    totalRetard: Int
    onTimeDays: Float
    absences: Int
  }

  input PayrollInput {
    present: Float
    acompte: Float
    extra: Float
    prime: Float
    infraction: Float
    doublage: Float
    mise_a_pied: Float
    retard: Int
    remarque: String
    clock_in: String
    clock_out: String
    p1_in: String
    p1_out: String
    p2_in: String
    p2_out: String
    salaire_net: Float
  }

  type Query {
    personnelStatus(filter: String, date: String): [PersonnelStatus]
    userAttendanceHistory(userId: ID!, startDate: String!, endDate: String!): [AttendanceRecord]
    getUserSchedule(userId: ID!): UserSchedule
    getAllSchedules: [UserSchedule]
    getUsers: [User]
    getAdvances(filter: String, month: String): [Advance]
    getRetards(date: String, startDate: String, endDate: String): [Retard]
    getAbsents(date: String, startDate: String, endDate: String): [Absent]
    getExtras(month: String, startDate: String, endDate: String): [Extra]
    getDoublages(month: String, startDate: String, endDate: String): [Doublage]
    getPayroll(month: String!, userId: ID): [PayrollRecord]
    getPayrollLogs(month: String!): [PayrollLogEntry]
    getUser(id: ID!): User
    getLogins: [User]
    getTopPerformers(month: String!): [PerformanceStats]
    login(username: String!, password: String!): LoginResult
    getCinCard(userId: ID!): CardCin
    getUserPhoto(userId: ID!): User
    getNotifications(userId: ID, limit: Int, excludeMachine: Boolean, onlyMachine: Boolean): [Notification]
    checkUserBlocked(username: String!): Boolean
    getModules: [AppModule]
    getModuleLicenses: [ModuleLicense]
    getInstallationInfo: InstallationInfo
  }

  type LoginResult {
    success: Boolean!
    message: String
    user: User
    token: String
  }

  type CardCin {
    id: ID!
    user_id: ID!
    cin_photo_front: String
    cin_photo_back: String
    uploaded_at: String
  }

  type Mutation {
    updateUserSchedule(userId: ID!, schedule: ScheduleInput!): UserSchedule
    addUser(input: UserInput!): User
    updateUser(id: ID!, input: UserInput!): User
    setDepartment(userIds: [ID!]!, departement: String!): Int
    toggleUserBlock(userId: ID!, isBlocked: Boolean!): User
    updateUserPermissions(userId: ID!, permissions: String!): User
    deleteUser(id: ID!): Boolean
    addAdvance(montant: Float!, user_id: ID!, motif: String!, date: String): Advance
    updateAdvance(id: ID!, date: String, montant: Float, motif: String): Advance
    updateAdvanceStatus(id: ID!, statut: String!): Advance
    deleteAdvance(id: ID!): Boolean
    addRetard(user_id: ID!, date: String!, reason: String): Retard
    deleteRetard(id: ID!): Boolean
    updateRetard(id: ID!, reason: String!): Retard
    addAbsent(user_id: ID!, date: String!, type: String!, reason: String): Absent
    deleteAbsent(id: ID!): Boolean
    updateAbsent(id: ID!, type: String, reason: String): Absent
    syncAttendance(date: String, userId: ID, month: String): Boolean
    addExtra(user_id: ID!, montant: Float!, date_extra: String!, motif: String): Extra
    deleteExtra(id: ID!): Boolean
    updateExtra(id: ID!, montant: Float, motif: String, date_extra: String): Extra
    addDoublage(user_id: ID!, montant: Float!, date: String!): Doublage
    deleteDoublage(id: ID!): Boolean
    updateDoublage(id: ID!, montant: Float, date: String): Doublage
    initPayrollMonth(month: String!): Boolean
    updatePayrollRecord(month: String!, id: ID!, input: PayrollInput!): PayrollRecord
    uploadCinCard(userId: ID!, cinPhotoFront: String, cinPhotoBack: String): CardCin
    createLoginAccount(username: String!, password: String!, role: String!, permissions: String): User
    updateLoginAccount(id: ID!, username: String, password: String, role: String, permissions: String): User
    deleteLoginAccount(id: ID!): Boolean
    blockLoginAccount(id: ID!, blocked: Boolean!): User
    migratePayrollUpdatedColumn(month: String!): Boolean
    markNotificationsAsRead(userId: ID!, onlyMachine: Boolean): Boolean
    markNotificationsListAsRead(ids: [ID]!): Boolean
    markNotificationAsRead(id: ID!): Boolean
    deleteOldNotifications: Boolean
    pardonLate(userId: ID!, date: String!): PayrollRecord
    changePassword(userId: ID!, oldPassword: String!, newPassword: String!): Boolean
    payUser(month: String!, userId: ID!, netSalary: Float): Boolean
    unpayUser(month: String!, userId: ID!): Boolean
    blockPayrollFiche(month: String!, userId: ID!, block: Boolean!): Boolean
    updateNbMonth(userId: ID!, nbmonth: Int!): Boolean
    installModuleFile(content: String!): ModuleInstallResult
    removeModuleLicense(licenseId: String!): Boolean
  }

  type AppModule {
    key: String!
    name: String!
    description: String
    tier: String!
    priceHT: Float
    routes: [String]
    features: [String]
    requires: [String]
    active: Boolean!
    licensed: Boolean!
    missingRequirements: [String]
    licenseId: String
    expiresAt: String
  }

  type ModuleLicense {
    licenseId: String!
    client: String
    modules: [String]
    issuedAt: String
    expiresAt: String
    maxEmployees: Int
    installedAt: String
    installedBy: String
    expired: Boolean
  }

  type InstallationInfo {
    installationId: String!
    employeeCount: Int
  }

  type ModuleInstallResult {
    success: Boolean!
    message: String
    modules: [String]
  }
`;

// Helper to format timestamps to HH:mm
const formatTime = (dateValue: any) => {
  if (!dateValue) return null;

  // If it's a Date object, use its components directly to avoid TZ shifts
  // Machine timestamps are intended to be wall-clock local time
  if (dateValue instanceof Date) {
    const h = String(dateValue.getHours()).padStart(2, '0');
    const m = String(dateValue.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }

  const str = String(dateValue);
  // If it's a raw machine string like "2025-12-29 07:15:00", just take the HH:mm
  if (str.match(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)) {
    return str.substring(11, 16);
  }

  // Already HH:mm
  if (str.match(/^\d{2}:\d{2}$/)) {
    return str;
  }

  try {
    const date = new Date(str);
    if (isNaN(date.getTime())) return str;

    // For ISO strings (like .toISOString()), we WANT the shift to Tunis
    if (str.includes('T') || str.includes('Z')) {
      return date.toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Africa/Tunis'
      });
    }

    // Default: use local components to avoid extra shift if it's already local
    const h = String(date.getHours()).padStart(2, '0');
    const m = String(date.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  } catch (e) { return str; }
};

// An employee whose planning gives the hours of the day (in / out) is judged on those hours,
// whatever the old « fixe » flag says: what the Planning shows is what is counted.
// A night post may end late (overtime, the replacement came late): its morning exit is accepted up to
// NIGHT_EXIT_GRACE minutes after the planned end, but never later than 1 hour before the next planned start.
const NIGHT_EXIT_GRACE = 6 * 60;
// A night worker often comes well before the planned start (18:40 for 19:30): the entry is accepted up to
// NIGHT_ENTRY_EARLY minutes before it. The morning exit of the night before never reaches that far.
const NIGHT_ENTRY_EARLY = 4 * 60;
const nightEntryFrom = (start: number, margin: number) => start - Math.max(margin, NIGHT_ENTRY_EARLY);
// A night post with one punch only: it is the exit (entry not punched) when it is nearer to the planned end than to the start.
const nightLoneExit = (punchMs: number, dayMs: number, post: { in: number; out: number }) =>
  punchMs > dayMs + ((post.in + 1440 + post.out) / 2) * 60000;
const nightExitEnd = (out: number, margin: number, sch: any, nextCol: string) => {
  let end = 1440 + out + Math.max(margin, NIGHT_EXIT_GRACE);
  const shift = String(sch?.[nextCol] || '').trim().toLowerCase();
  const m = /^(\d{1,2}):(\d{2})/.exec(String(sch?.[`${nextCol}_in`] || sch?.fixed_in || ''));
  if (shift && shift !== 'repos' && m) {
    const start = Number(m[1]) * 60 + Number(m[2]);
    // next post is a night one too: its early entries start NIGHT_ENTRY_EARLY before it
    end = Math.min(end, 1440 + (start >= 12 * 60 ? nightEntryFrom(start, margin) - 1 : start - 60));
  }
  return Math.max(end, 1440 + out + margin);
};
const hasTime = (v: any) => !!v && /\d{1,2}:\d{2}/.test(String(v));
const hasOwnHours = (sch: any) => !!sch && ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'].some((c) => !!sch[`${c}_in`] && !!sch[`${c}_out`]);

const formatDuration = (mins: number) => {
  if (!mins || mins <= 0) return "-";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0) {
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${m} min`;
};

// Simple cache with TTL (Time To Live)
interface CacheEntry {
  data: any;
  timestamp: number;
  ttl: number;
}

const cache = new Map<string, CacheEntry>();

const getCached = (key: string): any | null => {
  const entry = cache.get(key);
  if (!entry) return null;

  const now = Date.now();
  if (now - entry.timestamp > entry.ttl) {
    cache.delete(key);
    return null;
  }

  return entry.data;
};

const setCache = (key: string, data: any, ttl: number = 30000) => {
  cache.set(key, {
    data,
    timestamp: Date.now(),
    ttl,
  });
};

const lastSyncThrottle = new Map<string, number>();

// Internal helper to invalidate backend cache
const invalidateCache = () => {
  (global as any)._statusCache = {};
  cache.clear(); // Also clear the new cache
};

// Return full ISO string for comparison
// We need full timestamp for "lastPunch" comparison, not just HH:mm
const formatFullTime = (dateStr: string) => {
  if (!dateStr) return null;
  return new Date(dateStr).toISOString();
};

// Helper to format date only to YYYY-MM-DD using Local Time
const formatDateLocal = (dateInput: Date | string) => {
  if (!dateInput) return null;
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return null;

  // Extract YYYY-MM-DD in Tunisia context regardless of server TZ
  const s = d.toLocaleDateString('fr-FR', { timeZone: 'Africa/Tunis', day: '2-digit', month: '2-digit', year: 'numeric' });
  const [dd, mm, yyyy] = s.split('/');
  return `${yyyy}-${mm}-${dd}`;
};

// Internal helper to ensure notifications table exists
let notificationsInitPromise: Promise<void> | null = null;
const ensureNotificationsTable = async () => {
  if (notificationsInitPromise) return notificationsInitPromise;

  notificationsInitPromise = (async () => {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.notifications (
          id SERIAL PRIMARY KEY,
          type VARCHAR(50) NOT NULL,
          title VARCHAR(255) NOT NULL,
          message TEXT NOT NULL,
          timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          read BOOLEAN DEFAULT FALSE,
          user_id INT,
          user_done VARCHAR(255),
          url TEXT
        )
      `);
      // Ensure columns exist (sequential to save connections)
      await pool.query('ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS user_done VARCHAR(255)');
      await pool.query('ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS url TEXT');
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id)`);
      if (!(await pool.query("SELECT 1 FROM pg_indexes WHERE indexname = 'idx_notifications_timestamp'")).rowCount) {
        try { await pool.query(`CREATE INDEX idx_notifications_timestamp ON public.notifications(timestamp DESC)`); } catch (e) { }
      }
    } catch (e) {
      console.error("Notifications Table Creation Error:", e);
      notificationsInitPromise = null; // Allow retry on failure
    }
  })();

  return notificationsInitPromise;
};

// Internal helper to create notifications
const getTunisiaTime = () => {
  const d = new Date();
  const options: Intl.DateTimeFormatOptions = { timeZone: 'Africa/Tunis', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false };
  const formatter = new Intl.DateTimeFormat('en-US', options);
  const parts = formatter.formatToParts(d);
  const getPart = (type: string) => parts.find(p => p.type === type)?.value || '00';
  return `${getPart('year')}-${getPart('month')}-${getPart('day')} ${getPart('hour')}:${getPart('minute')}:${getPart('second')}`;
};

const createNotification = async (type: string, title: string, message: string, userId: string | null = null, userDone: string | null = null, url: string | null = null, customTimestamp: string | null = null) => {
  try {
    await ensureNotificationsTable();
    const timestamp = customTimestamp || getTunisiaTime();

    await pool.query(
      `INSERT INTO public.notifications (type, title, message, user_id, user_done, url, timestamp) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [type, title, message, userId, userDone, url, timestamp]
    );
  } catch (e) {
    console.error("Notification Error:", e);
  }
};

// Internal helper to clean old notifications (> 30 days)
const cleanOldNotifications = async () => {
  try {
    await pool.query("DELETE FROM public.notifications WHERE timestamp < NOW() - INTERVAL '30 days'");
  } catch (e) {
    console.error("Cleanup Error:", e);
  }
};

// Helper to format date and time to YYYY-MM-DDTHH:mm using Local Time
const formatDateTimeLocal = (dateInput: Date | string) => {
  if (!dateInput) return null;
  const d = new Date(dateInput);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${mins}`;
};

// Helper to normalize machine timestamps to Tunis (+01:00) context
const parseMachineDate = (v: any) => {
  if (!v) return new Date();
  if (v instanceof Date) {
    const pad = (n: number) => String(n).padStart(2, '0');
    // Re-construct as an ISO string with +01:00 timezone
    const s = `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}T${pad(v.getHours())}:${pad(v.getMinutes())}:${pad(v.getSeconds())}.000+01:00`;
    return new Date(s);
  }
  if (typeof v === 'string') {
    if (v.match(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)) {
      return new Date(v.replace(" ", "T") + ".000+01:00");
    }
    return new Date(v);
  }
  return new Date(v);
};

// Helper to determine shift
// Helper to get hour in Tunisia timezone (UTC+1)
const getTunisiaHour = (date: Date): number => {
  return parseInt(date.toLocaleTimeString('fr-FR', { hour: '2-digit', hour12: false, timeZone: 'Africa/Tunis' }));
};

const getTunisiaMinute = (date: Date): number => {
  return parseInt(date.toLocaleTimeString('fr-FR', { minute: '2-digit', hour12: false, timeZone: 'Africa/Tunis' }));
};

const determineShift = (first: Date, last: Date | null, isOngoing: boolean) => {
  if (!first) return "Non défini";

  const startHour = getTunisiaHour(first);

  // SOIR: Starts afternoon/evening (>= 14:00)
  // User definition: Entrée 15:00 -> Soir (We use 14 to allow early arrival)
  if (startHour >= 14) {
    return "Soir";
  }

  // MATIN vs DOUBLAGE (Starts < 15:00)

  // Calculate duration or "current lateness"
  const now = new Date();
  // Use 'last' if finished, else use 'now' for ongoing duration check
  const endTime = (isOngoing || !last) ? now : last;

  // If completed shift
  if (!isOngoing && last) {
    // Duration in hours
    const duration = (last.getTime() - first.getTime()) / (1000 * 60 * 60);

    // If they stayed very long (e.g. 5am to 4am next day = 23h, or 5am to 22pm = 17h)
    // Matin ends at 17:00 (12h duration).
    // Let's say overlap/buffer is around 14h.
    if (duration > 14) return "Doublage";

    return "Matin";
  }

  // If ONGOING shift
  if (isOngoing) {
    // Simple shift determination logic for live users
    const durationSoFar = (now.getTime() - first.getTime()) / (1000 * 60 * 60);
    const currentHour = getTunisiaHour(now);

    if (durationSoFar > 10 || currentHour >= 18 || currentHour < 7) {
      return "Doublage";
    }
    return "Matin";
  }

  return "Non défini";
};

const getLogicalDate = (date: Date) => {
  // If before 4AM Tunisia, it belongs to previous day
  const d = new Date(date);
  const h = getTunisiaHour(d);
  if (h < 4) {
    d.setDate(d.getDate() - 1);
  }
  // Standardize to 12:00 to avoid TZ edge case flips when just Y-M-D is extracted
  d.setHours(12, 0, 0, 0);
  return d;
};

// Helper to auto-create indexes on dynamic tables
const indexedTables = new Set<string>();
const ensureTableIndexes = async (tableName: string) => {
  if (indexedTables.has(tableName)) return;
  try {
    // Indexes for dynamic daily tables
    await pool.query(`CREATE INDEX IF NOT EXISTS "idx_${tableName}_device_time" ON public."${tableName}" (device_time)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS "idx_${tableName}_user_id" ON public."${tableName}" (user_id, device_time)`);
    indexedTables.add(tableName);
  } catch (e) { /* ignore if table doesn't exist yet */ }
};

let usersSchemaPromise: Promise<void> | null = null;
const ensureUsersSchema = async () => {
  if (usersSchemaPromise) return usersSchemaPromise;
  usersSchemaPromise = (async () => {
    try {
      await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_coupure BOOLEAN DEFAULT false');
      await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_fixed BOOLEAN DEFAULT false');
      await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS cnss VARCHAR(20)');
      // « auto » = written by the calculation. A line typed by a person (auto = FALSE) is never erased by it.
      await pool.query('ALTER TABLE public.absents ADD COLUMN IF NOT EXISTS auto BOOLEAN DEFAULT FALSE');
      await pool.query('ALTER TABLE public.retards ADD COLUMN IF NOT EXISTS auto BOOLEAN DEFAULT FALSE');
      const done = await pool.query(`SELECT 1 FROM public.app_settings WHERE key = 'auto_flags_migrated'`).catch(() => ({ rows: [] as any[] }));
      if (!done.rows.length) {
        // Once: the lines the calculation wrote before this column existed are recognised by their wording.
        await pool.query(`UPDATE public.absents SET auto = TRUE WHERE type = 'Absence' AND reason LIKE 'Absence injustifiée%'`);
        await pool.query(`UPDATE public.retards SET auto = TRUE WHERE reason ~ '^([0-9]+ min|[0-9]+h( [0-9]+m)?)$'`);
        await pool.query(`INSERT INTO public.app_settings (key, value) VALUES ('auto_flags_migrated', '1') ON CONFLICT (key) DO NOTHING`).catch(() => { });
      }
    } catch (e) {
      console.error("ensureUsersSchema error:", e);
    }
  })();
  return usersSchemaPromise;
};

let staticIndexesPromise: Promise<void> | null = null;
const ensureStaticIndexes = async () => {
  if (staticIndexesPromise) return staticIndexesPromise;

  staticIndexesPromise = (async () => {
    try {
      await ensureUsersSchema();
      const queries = [
        `CREATE INDEX IF NOT EXISTS idx_users_username ON public.users(username)`,
        `CREATE INDEX IF NOT EXISTS idx_users_departement ON public.users("département")`,
        `CREATE INDEX IF NOT EXISTS idx_avances_user_id_date ON public.avances(user_id, date)`,
        `CREATE INDEX IF NOT EXISTS idx_retards_user_id_date ON public.retards(user_id, date)`,
        `CREATE INDEX IF NOT EXISTS idx_extras_user_id_date ON public.extras(user_id, date_extra)`,
        `CREATE INDEX IF NOT EXISTS idx_doublages_user_id_date ON public.doublages(user_id, date)`,
        `CREATE INDEX IF NOT EXISTS idx_avances_date ON public.avances(date)`,
        `CREATE INDEX IF NOT EXISTS idx_retards_date ON public.retards(date)`,
        `CREATE INDEX IF NOT EXISTS idx_absents_date ON public.absents(date)`,
        `CREATE INDEX IF NOT EXISTS idx_extras_date_extra ON public.extras(date_extra)`,
        `CREATE INDEX IF NOT EXISTS idx_doublages_date ON public.doublages(date)`,
        `ALTER TABLE public.extras ADD COLUMN IF NOT EXISTS motif TEXT`,
        `CREATE TABLE IF NOT EXISTS public.doublages(
          id SERIAL PRIMARY KEY,
          user_id INT,
          username VARCHAR(100),
          montant FLOAT,
          date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`
      ];
      // Run sequentially to avoid connection spike
      for (const q of queries) {
        try { await pool.query(q); } catch (e) { }
      }
      // Ensure user_schedules has new columns
      try {
        await pool.query(`ALTER TABLE public.user_schedules ADD COLUMN IF NOT EXISTS is_coupure BOOLEAN DEFAULT FALSE`);
        await pool.query(`ALTER TABLE public.user_schedules ADD COLUMN IF NOT EXISTS is_fixed BOOLEAN DEFAULT FALSE`);
        await pool.query(`ALTER TABLE public.user_schedules ADD COLUMN IF NOT EXISTS p1_in VARCHAR(10)`);
        await pool.query(`ALTER TABLE public.user_schedules ADD COLUMN IF NOT EXISTS p1_out VARCHAR(10)`);
        await pool.query(`ALTER TABLE public.user_schedules ADD COLUMN IF NOT EXISTS p2_in VARCHAR(10)`);
        await pool.query(`ALTER TABLE public.user_schedules ADD COLUMN IF NOT EXISTS p2_out VARCHAR(10)`);
        await pool.query(`ALTER TABLE public.user_schedules ADD COLUMN IF NOT EXISTS fixed_in VARCHAR(10)`);
        await pool.query(`ALTER TABLE public.user_schedules ADD COLUMN IF NOT EXISTS fixed_out VARCHAR(10)`);

        const days = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
        for (const d of days) {
          await pool.query(`ALTER TABLE public.user_schedules ADD COLUMN IF NOT EXISTS ${d}_in VARCHAR(10)`);
          await pool.query(`ALTER TABLE public.user_schedules ADD COLUMN IF NOT EXISTS ${d}_out VARCHAR(10)`);
        }
      } catch (e) { }
    } catch (e) {
      console.error("Index creation error:", e);
      staticIndexesPromise = null;
    }
  })();

  return staticIndexesPromise;
};

// Early-morning punches (00:00–04:00) are usually the end of the previous night. But an employee whose
// shift starts early (06:00 for example) and who comes in at 03:00 is ARRIVING for the same day.
// A punch of that window belongs to its own day when that day's planned start is at most 4 hours later
// and the evening before was not a night shift (then the punch is the end of that night, as before).
let earlySchedCache: { at: number; map: Map<number, any> } | null = null;
const earlySchedules = async () => {
  if (earlySchedCache && Date.now() - earlySchedCache.at < 60000) return earlySchedCache.map;
  const map = new Map<number, any>();
  try { (await pool.query('SELECT * FROM public.user_schedules')).rows.forEach((r: any) => map.set(Number(r.user_id), r)); } catch { /* no planning yet */ }
  earlySchedCache = { at: Date.now(), map };
  return map;
};
const EARLY_COLS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
const hm = (v: any) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(v || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const plannedStart = (sch: any, col: string) => {
  const shift = String(sch?.[col] || '').trim().toLowerCase();
  if (!sch || !shift || shift === 'repos') return null;
  const own = hm(sch[`${col}_in`]) ?? hm(sch.fixed_in);
  if (own !== null) return own;
  return shift === 'matin' ? 7 * 60 : shift === 'soir' ? 16 * 60 : null;
};
const isNightShift = (sch: any, col: string) => {
  const shift = String(sch?.[col] || '').trim().toLowerCase();
  if (!sch || !shift || shift === 'repos') return false;
  if (shift === 'nuit') return true;
  const a = hm(sch[`${col}_in`]) ?? hm(sch.fixed_in), b = hm(sch[`${col}_out`]) ?? hm(sch.fixed_out);
  return a !== null && b !== null && a >= 12 * 60 && b <= a;
};
/** day: 'YYYY-MM-DD' of the punch, minutes: its time of day (< 240). */
const isEarlyArrival = (sch: any, day: string, minutes: number) => {
  const [y, m, d] = day.split('-').map(Number);
  const dow = new Date(y, m - 1, d, 12).getDay();
  const start = plannedStart(sch, EARLY_COLS[dow]);
  if (start === null || start >= 12 * 60 || start < minutes || start - minutes > 4 * 60) return false;
  return !isNightShift(sch, EARLY_COLS[(dow + 6) % 7]);
};

const fetchDayPunches = async (logicalDate: Date, userId: string | null = null) => {
  // Construct table names
  const y1 = logicalDate.getFullYear();
  const m1 = String(logicalDate.getMonth() + 1).padStart(2, '0');
  const d1 = String(logicalDate.getDate()).padStart(2, '0');
  const table1 = `${y1}_${m1}_${d1}`;

  const nextDay = new Date(logicalDate);
  nextDay.setDate(nextDay.getDate() + 1);
  const y2 = nextDay.getFullYear();
  const m2 = String(nextDay.getMonth() + 1).padStart(2, '0');
  const d2 = String(nextDay.getDate()).padStart(2, '0');
  const table2 = `${y2}_${m2}_${d2}`;

  // Time boundaries - Strict 24h window starting at 04:00 AM
  // From midnight: the 00:00–04:00 punches of this day are kept only when they are an early arrival (see isEarlyArrival).
  const startStr = `${y1}-${m1}-${d1} 00:00:00`;
  const endStr = `${y2}-${m2}-${d2} 04:00:00`;
  const day1 = `${y1}-${m1}-${d1}`, day2 = `${y2}-${m2}-${d2}`;

  let punches: any[] = [];

  // Query both tables in parallel
  const [res1, res2] = await Promise.all([
    (async () => {
      // Try to ensure index, but don't block query if it fails
      try { await ensureTableIndexes(table1); } catch (e) { console.error(`Index creation failed for ${table1}`, e); }

      try {
        let q1 = `SELECT device_time, user_id, to_char(device_time, 'YYYY-MM-DD') AS pday, (EXTRACT(HOUR FROM device_time) * 60 + EXTRACT(MINUTE FROM device_time))::int AS pmin FROM public."${table1}" WHERE device_time >= $1 AND device_time < $2`;
        const params1 = [startStr, endStr];
        if (userId) {
          q1 += ` AND user_id = $3`;
          params1.push(userId);
        }
        q1 += ` ORDER BY device_time ASC`;
        return await pool.query(q1, params1);
      } catch (e: any) {
        // Suppress "relation does not exist" error as it's expected for future/missing tables
        if (!e.message.includes('does not exist')) {
          console.error(`[fetchDayPunches] Error fetching from ${table1}:`, e.message);
        }
        return { rows: [] };
      }
    })(),
    (async () => {
      // Try to ensure index, but don't block query if it fails
      try { await ensureTableIndexes(table2); } catch (e) { /* ignore */ }

      try {
        let q2 = `SELECT device_time, user_id, to_char(device_time, 'YYYY-MM-DD') AS pday, (EXTRACT(HOUR FROM device_time) * 60 + EXTRACT(MINUTE FROM device_time))::int AS pmin FROM public."${table2}" WHERE device_time >= $1 AND device_time < $2`;
        const params2 = [startStr, endStr];
        if (userId) {
          q2 += ` AND user_id = $3`;
          params2.push(userId);
        }
        q2 += ` ORDER BY device_time ASC`;
        return await pool.query(q2, params2);
      } catch (e: any) {
        // Suppress "relation does not exist" error
        if (!e.message.includes('does not exist')) {
          console.error(`[fetchDayPunches] Error fetching from ${table2}:`, e.message);
        }
        return { rows: [] };
      }
    })()
  ]);

  const sched = await earlySchedules();
  const allRows = [...res1.rows, ...res2.rows].filter((p: any) => {
    const mins = Number(p.pmin);
    if (!(mins < 240)) return true;
    const early = isEarlyArrival(sched.get(Number(p.user_id)), p.pday, mins);
    if (p.pday === day1) return early;   // this morning before 04:00: only an early arrival is ours
    if (p.pday === day2) return !early;  // next morning before 04:00: ours unless it is the next day's arrival
    return true;
  });

  // Deduplicate punches: if same user punches within 5 minutes, keep only the first one
  const cleaned: any[] = [];
  const lastPunchByUser = new Map<number, number>();

  // Sort by time just in case
  allRows.sort((a, b) => new Date(a.device_time).getTime() - new Date(b.device_time).getTime());

  for (const p of allRows) {
    const userId = Number(p.user_id);
    const punchTime = new Date(p.device_time).getTime();
    const lastTime = lastPunchByUser.get(userId);

    if (lastTime === undefined || (punchTime - lastTime) > 5 * 60 * 1000) {
      cleaned.push(p);
      lastPunchByUser.set(userId, punchTime);
    }
  }

  return cleaned;
};

const initializedMonths = new Set();
const inProgressInitializations = new Map();

async function initializePayrollTable(month: string) {
  if (initializedMonths.has(month)) return true;
  if (inProgressInitializations.has(month)) return inProgressInitializations.get(month);

  const tableName = `paiecurrent_${month}`;

  // Ensure table and latest columns exist, then fill gaps if any

  const initPromise = (async () => {
    const tableName = `paiecurrent_${month}`;
    if (!/^\d{4}_\d{2}$/.test(month)) throw new Error("Format de mois invalide. Utilisez YYYY_MM");

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const lockId = 123456789 + parseInt(month.replace('_', ''));
      await client.query('SELECT pg_advisory_xact_lock($1)', [lockId]);

      await client.query(`
        CREATE TABLE IF NOT EXISTS public.doublages(
        id SERIAL PRIMARY KEY,
        user_id INT,
        username VARCHAR(100),
        montant FLOAT,
        date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS public."${tableName}"(
          id SERIAL PRIMARY KEY,
          user_id INT,
          username VARCHAR(100),
          date DATE,
          present FLOAT DEFAULT 0,
          acompte FLOAT DEFAULT 0,
          extra FLOAT DEFAULT 0,
          prime FLOAT DEFAULT 0,
          infraction FLOAT DEFAULT 0,
          doublage FLOAT DEFAULT 0,
          mise_a_pied FLOAT DEFAULT 0,
          retard INT DEFAULT 0,
          remarque TEXT,
          clock_in VARCHAR(50),
          clock_out VARCHAR(50),
          updated BOOLEAN DEFAULT FALSE,
          paid boolean NOT NULL DEFAULT false,
          p2_in VARCHAR(50),
          p2_out VARCHAR(50),
          salaire_net FLOAT DEFAULT 0,
          log TEXT,
          block BOOLEAN DEFAULT FALSE,
          UNIQUE(user_id, date)
        )
      `);
      try {
        await client.query(`ALTER TABLE public."${tableName}" ALTER COLUMN present TYPE FLOAT`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS retard INT DEFAULT 0`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS prime FLOAT DEFAULT 0`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS infraction FLOAT DEFAULT 0`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS doublage FLOAT DEFAULT 0`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS mise_a_pied FLOAT DEFAULT 0`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS clock_in VARCHAR(50)`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS clock_out VARCHAR(50)`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS updated BOOLEAN DEFAULT FALSE`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS p1_in VARCHAR(50)`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS p1_out VARCHAR(50)`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS p2_in VARCHAR(50)`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS p2_out VARCHAR(50)`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS salaire_net FLOAT DEFAULT 0`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS log TEXT`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS block BOOLEAN DEFAULT FALSE`);
        await client.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS punches TEXT`);
        // Index on date for the per-day lookups (personnelStatus uses WHERE date = $1)
        await client.query(`CREATE INDEX IF NOT EXISTS "idx_${tableName}_date" ON public."${tableName}" (date)`);

        await client.query(`
          DO $$
          BEGIN 
            IF EXISTS(
              SELECT 1 FROM information_schema.columns 
              WHERE table_name = '${tableName}' AND column_name = 'mise_a_pied' AND data_type = 'boolean'
            ) THEN
              ALTER TABLE public."${tableName}" ALTER COLUMN mise_a_pied DROP DEFAULT;
              ALTER TABLE public."${tableName}" ALTER COLUMN mise_a_pied TYPE FLOAT USING(CASE WHEN mise_a_pied THEN 1.0 ELSE 0.0 END);
              ALTER TABLE public."${tableName}" ALTER COLUMN mise_a_pied SET DEFAULT 0;
            END IF;
          END $$;
        `);
      } catch (e) {
        console.error("Self-healing schema error:", e);
      }

      const [year, monthIdx] = month.split('_').map(Number);
      const daysInMonth = new Date(year, monthIdx, 0).getDate();
      const usersRes = await client.query('SELECT id, username FROM public.users');

      const userIds: number[] = [];
      const usernames: string[] = [];
      const dates: string[] = [];

      for (const user of usersRes.rows) {
        for (let d = 1; d <= daysInMonth; d++) {
          userIds.push(user.id);
          usernames.push(user.username);
          dates.push(`${year}-${String(monthIdx).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
        }
      }

      if (userIds.length > 0) {
        await client.query(`
          INSERT INTO public."${tableName}"(user_id, username, date) 
          SELECT * FROM unnest($1::int[], $2::text[], $3::date[]) 
          ON CONFLICT (user_id, date) DO NOTHING
        `, [userIds, usernames, dates]);
      }
      await client.query('COMMIT');
      initializedMonths.add(month);
      return true;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  })();

  inProgressInitializations.set(month, initPromise);
  try {
    return await initPromise;
  } finally {
    inProgressInitializations.delete(month);
  }
}

const punchColumnReady = new Set<string>();
async function recomputePayrollForDate(targetDateStr: string, specificUserId: string | null = null) {
  invalidateCache();
  const todayNow = new Date();
  const targetDate = targetDateStr ? new Date(targetDateStr + 'T12:00:00') : new Date();
  const logicalDay = getLogicalDate(targetDate);
  const dayOfWeekIndex = logicalDay.getDay();
  const dateSQL = formatDateLocal(logicalDay); // YYYY-MM-DD
  if (!dateSQL) return;
  // Rules the administrator manages in Paramètres → Règles de pointage.
  const rules = await getPointageRules();
  const isChef = (u: any) => rules.chef.on && u.departement === 'Chef_Cuisine';

  const monthKey = dateSQL.substring(0, 7).replace('-', '_');
  // Need to ensure table exists
  await Promise.all([
    initializePayrollTable(monthKey),
    ensureUsersSchema()
  ]);

  const dayCols = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
  const dayCol = dayCols[dayOfWeekIndex];

  // Fetch all data in parallel to minimize round-trip latency
  const nextDateSQL = formatDateLocal(new Date(logicalDay.getTime() + 86400000));
  const userClause = specificUserId ? ' AND user_id = $3 ' : '';
  const subParams = specificUserId ? [dateSQL, nextDateSQL, specificUserId] : [dateSQL, nextDateSQL];

  const [usersRes, schedulesRes, allPunches, retardsRes, absentsRes, advancesRes, extrasRes, doublagesRes, notificationsRes] = await Promise.all([
    pool.query(specificUserId ? 'SELECT id, username, "département" as departement, is_coupure, is_fixed FROM public.users WHERE id = $1' : 'SELECT id, username, "département" as departement, is_coupure, is_fixed FROM public.users', specificUserId ? [specificUserId] : []),
    pool.query(specificUserId ? 'SELECT * FROM public.user_schedules WHERE user_id = $1' : 'SELECT * FROM public.user_schedules', specificUserId ? [specificUserId] : []),
    fetchDayPunches(logicalDay, specificUserId),
    pool.query(`SELECT * FROM public.retards WHERE date >= $1 AND date < $2 ${userClause}`, subParams),
    pool.query(`SELECT * FROM public.absents WHERE date >= $1 AND date < $2 ${userClause}`, subParams),
    pool.query(`SELECT user_id, SUM(montant) as total FROM public.avances WHERE date >= $1 AND date < $2 AND (statut = 'Payé' OR statut = 'Validé' OR statut = 'En attente') ${userClause} GROUP BY user_id`, subParams),
    pool.query(`SELECT * FROM public.extras WHERE date_extra >= $1 AND date_extra < $2 ${userClause}`, subParams),
    pool.query(`SELECT user_id, SUM(montant) as total FROM public.doublages WHERE date >= $1 AND date < $2 ${userClause} GROUP BY user_id`, subParams),
    pool.query("SELECT message FROM public.notifications WHERE timestamp >= $1 AND timestamp < ($2::date + 1)", [dateSQL, nextDateSQL])
  ]);

  const users = usersRes.rows;
  const schedules = schedulesRes.rows;
  const notificationMessages = new Set<string>(notificationsRes.rows.map((n: any) => String(n.message)));

  const retardsMap = new Map<number, any>();
  retardsRes.rows.filter((r: any) => !r.auto).forEach((r: any) => retardsMap.set(Number(r.user_id), r));

  const absentsMap = new Map<number, any[]>();
  absentsRes.rows.filter((a: any) => !a.auto).forEach((a: any) => {
    const uid = Number(a.user_id);
    if (!absentsMap.has(uid)) absentsMap.set(uid, []);
    absentsMap.get(uid)!.push(a);
  });

  const advancesMap = new Map<number, number>();
  advancesRes.rows.forEach((a: any) => advancesMap.set(Number(a.user_id), parseFloat(a.total || 0)));

  const extrasMap = new Map<number, any[]>();
  extrasRes.rows.forEach((e: any) => {
    const uid = Number(e.user_id);
    if (!extrasMap.has(uid)) extrasMap.set(uid, []);
    extrasMap.get(uid)!.push(e);
  });

  const doublagesMap = new Map<number, number>();
  doublagesRes.rows.forEach((d: any) => doublagesMap.set(Number(d.user_id), parseFloat(d.total || 0)));

  const schedulesMap = new Map<number, any>();
  schedulesRes.rows.forEach((s: any) => schedulesMap.set(Number(s.user_id), s));

  // Group punches by user_id
  const punchesByUser = new Map();
  allPunches.forEach((p: any) => {
    const uid = Number(p.user_id);
    if (!punchesByUser.has(uid)) punchesByUser.set(uid, []);
    punchesByUser.get(uid).push(p);
  });

  const payrollTableName = `paiecurrent_${monthKey}`;

  // Every fingerprint of the day is kept on the line (« 06:42,16:39,23:39,23:46 »), for the screens and the work time.
  if (!punchColumnReady.has(payrollTableName)) {
    await pool.query(`ALTER TABLE public."${payrollTableName}" ADD COLUMN IF NOT EXISTS punches TEXT`);
    punchColumnReady.add(payrollTableName);
  }
  // Pre-fetch 'updated' flags for all relevant users in one go
  const updatedFlagsQ = `SELECT user_id, updated, present, retard, remarque, clock_in, clock_out, mise_a_pied, p1_in, p1_out, p2_in, p2_out FROM public."${payrollTableName}" WHERE date = $1 ${specificUserId ? ' AND user_id = $2 ' : ''}`;
  const updatedFlagsP = specificUserId ? [dateSQL, specificUserId] : [dateSQL];
  const updatedFlagsRes = await pool.query(updatedFlagsQ, updatedFlagsP);
  const updatedFlagsMap = new Map<number, boolean>();
  updatedFlagsRes.rows.forEach((r: any) => updatedFlagsMap.set(Number(r.user_id), !!r.updated));
  const storedDay = new Map<number, any>();
  updatedFlagsRes.rows.forEach((r: any) => storedDay.set(Number(r.user_id), r));

  // ---- A day of an earlier week ------------------------------------------------
  // The planning table holds the CURRENT week only. For an earlier week the posts are read from the
  // planning stored for that week. When someone who works on a weekly planning has nothing stored
  // for that day, the day already calculated is kept as it is instead of being judged with this week's posts.
  const mondayOfDay = (d: Date) => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return formatDateLocal(x) as string; };
  const weekOfDate = mondayOfDay(logicalDay);
  const isEarlierWeek = weekOfDate < mondayOfDay(getLogicalDate(new Date()));
  const frozenUsers = new Set<number>();
  if (isEarlierWeek) {
    const [storedWeek, weekly] = await Promise.all([
      pool.query(
        `SELECT (r.value->>'userId')::int AS uid, r.value->'after' AS after
           FROM public.planning_changes c, jsonb_array_elements(c.rows) r
          WHERE c.status = 'Validé' AND c.week_start = $1::date ORDER BY c.id`, [weekOfDate]).catch(() => ({ rows: [] as any[] })),
      pool.query(
        `SELECT DISTINCT (r.value->>'userId')::int AS uid
           FROM public.planning_changes c, jsonb_array_elements(c.rows) r
          WHERE c.status = 'Validé' AND c.week_start IS NOT NULL`).catch(() => ({ rows: [] as any[] })),
    ]);
    const kept = await pool.query(`SELECT user_id, schedule FROM public.week_schedules WHERE week_start = $1::date`, [weekOfDate]).catch(() => ({ rows: [] as any[] }));
    const keptBy = new Map<number, any>(kept.rows.map((x: any) => [Number(x.user_id), x.schedule]));
    const afterBy = new Map<number, any>();
    storedWeek.rows.forEach((x: any) => afterBy.set(Number(x.uid), { ...(afterBy.get(Number(x.uid)) || {}), ...(x.after || {}) }));
    const onWeeklyPlanning = new Set<number>(weekly.rows.map((x: any) => Number(x.uid)));
    for (const u of users) {
      const uid = Number(u.id), after = afterBy.get(uid);
      if (after && after[dayCol]) {
        const merged: any = { ...(schedulesMap.get(uid) || { user_id: uid }) };
        for (const k of Object.keys(after)) {
          if (!dayCols.includes(k) || !after[k]) continue;
          merged[k] = after[k].shift; merged[`${k}_in`] = after[k].in || null; merged[`${k}_out`] = after[k].out || null;
          if (after[k].in) { merged.is_fixed = true; merged.is_coupure = false; }
        }
        schedulesMap.set(uid, merged);
      } else if (keptBy.has(uid)) {
        // No planning change stored for that week: the copy of the planning kept that week is used.
        schedulesMap.set(uid, { ...keptBy.get(uid), user_id: uid });
      } else if (onWeeklyPlanning.has(uid) && storedDay.has(uid)) frozenUsers.add(uid);
    }
  }

  // ---- Night posts (for example 19:30 -> 07:30) -------------------------------
  // The working day of the application runs from 04:00 to 04:00, so the exit of a
  // night post falls on the NEXT day. It is brought back to the night it closes,
  // and it is no longer read as an entry on the following morning.
  const minutesOf = (t: any) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const nightPost = (shift: any, tIn: any, tOut: any) => {
    const name = String(shift || '').trim().toLowerCase();
    if (!name || name === 'repos') return null;
    const a = minutesOf(tIn), b = minutesOf(tOut);
    return a !== null && b !== null && a >= 12 * 60 && b <= a ? { in: a, out: b } : null;
  };
  const NIGHT_MARGIN = Math.round(rules.night.marginHours * 60); // minutes accepted before the entry and after the exit
  const dayBase = new Date(`${dateSQL}T00:00:00.000+01:00`).getTime();
  const prevDayCol = dayCols[(dayOfWeekIndex + 6) % 7];
  const usesDayHours = (u: any, sch: any) => rules.night.on && ((!!sch?.is_fixed) || (!!u.is_fixed) || hasOwnHours(sch)) && !((!!sch?.is_coupure) || (!!u.is_coupure)) && !isChef(u);
  const tonight = (u: any, sch: any) => usesDayHours(u, sch) ? nightPost(sch?.[dayCol], sch?.[`${dayCol}_in`] || sch?.fixed_in, sch?.[`${dayCol}_out`] || sch?.fixed_out) : null;

  // On a Monday the planning table already holds the new week: yesterday's post is read from the week before.
  const lastSunday = new Map<number, any>();
  if (dayOfWeekIndex === 1) {
    const prevMonday = formatDateLocal(new Date(logicalDay.getTime() - 7 * 86400000));
    const r = await pool.query(
      `SELECT (r.value->>'userId')::int AS uid, r.value->'after'->'dim' AS d
         FROM public.planning_changes c, jsonb_array_elements(c.rows) r
        WHERE c.status = 'Validé' AND c.week_start = $1::date ORDER BY c.id`, [prevMonday]).catch(() => ({ rows: [] as any[] }));
    r.rows.forEach((x: any) => { if (x.d) lastSunday.set(Number(x.uid), x.d); });
  }
  const lastNight = (u: any, sch: any) => {
    if (!usesDayHours(u, sch)) return null;
    const d = dayOfWeekIndex === 1 ? lastSunday.get(Number(u.id)) : null;
    if (d) return nightPost(d.shift, d.in, d.out);
    return nightPost(sch?.[prevDayCol], sch?.[`${prevDayCol}_in`] || sch?.fixed_in, sch?.[`${prevDayCol}_out`] || sch?.fixed_out);
  };

  const nextPunchesByUser = new Map<number, any[]>();
  if (users.some((u: any) => tonight(u, schedulesMap.get(Number(u.id))))) {
    const nextPunches = await fetchDayPunches(new Date(logicalDay.getTime() + 86400000), specificUserId);
    nextPunches.forEach((p: any) => {
      const uid = Number(p.user_id);
      if (!nextPunchesByUser.has(uid)) nextPunchesByUser.set(uid, []);
      nextPunchesByUser.get(uid)!.push(p);
    });
  }

  // Process all users in parallel to minimize round-trip latency
  const pendingNotifications: any[] = [];
  const usersData = await Promise.all(users.map(async (user: any) => {
    const userIdNum = Number(user.id);
    let userPunches = punchesByUser.get(userIdNum) || [];
    const scheduleOfUser = schedulesMap.get(userIdNum);
    const nightNow = tonight(user, scheduleOfUser);
    const nightBefore = nightNow ? null : lastNight(user, scheduleOfUser);
    const punchMs = (p: any) => parseMachineDate(p.device_time).getTime();
    if (nightNow) {
      const from = dayBase + nightEntryFrom(nightNow.in, NIGHT_MARGIN) * 60000;
      const to = dayBase + nightExitEnd(nightNow.out, NIGHT_MARGIN, scheduleOfUser, dayCols[(dayOfWeekIndex + 1) % 7]) * 60000;
      userPunches = [...userPunches, ...(nextPunchesByUser.get(userIdNum) || [])].filter((p: any) => punchMs(p) >= from && punchMs(p) <= to);
    } else if (nightBefore) {
      // The first punches of this morning close last night's post.
      let cut = dayBase + (nightExitEnd(nightBefore.out, NIGHT_MARGIN, scheduleOfUser, dayCol) - 1440) * 60000;
      const startsAt = usesDayHours(user, scheduleOfUser) && String(scheduleOfUser?.[dayCol] || '').trim().toLowerCase() !== 'repos'
        ? minutesOf(scheduleOfUser?.[`${dayCol}_in`]) : null;
      if (startsAt !== null) cut = Math.min(cut, dayBase + (startsAt - 60) * 60000);
      userPunches = userPunches.filter((p: any) => punchMs(p) > cut);
    }
    const nightEndsAt = nightNow ? dayBase + nightExitEnd(nightNow.out, NIGHT_MARGIN, scheduleOfUser, dayCols[(dayOfWeekIndex + 1) % 7]) * 60000 : 0;
    userPunches.sort((a: any, b: any) => parseMachineDate(a.device_time).getTime() - parseMachineDate(b.device_time).getTime());

    // Deduplicate: ignore punches within 60 seconds of each other (prevents double-tap issues)
    const dedupedPunches = [];
    let lastMoment = 0;
    for (const p of userPunches) {
      const currentMoment = parseMachineDate(p.device_time).getTime();
      if (currentMoment - lastMoment > 60000) {
        dedupedPunches.push(p);
        lastMoment = currentMoment;
      }
    }
    userPunches = dedupedPunches;
    const punchList = userPunches.length ? userPunches.map((p: any) => formatTime(p.device_time)).join(',') : null;


    const schedule = schedulesMap.get(userIdNum);
    let shiftType = schedule ? schedule[dayCol] : "Repos";
    // A day left blank in the planning is a day without work, never an absence.
    if (!shiftType || !String(shiftType).trim()) shiftType = "Repos";

    // No work planned that day: whoever comes anyway is present, never late.
    const unplannedDay = shiftType === "Repos";
    // Override Repos if they actually came to work, so the day is counted
    if (userPunches.length > 0 && shiftType === "Repos") {
      shiftType = "Matin";
    }

    // Dynamic Shift Detection Override
    if (userPunches.length > 0) {
      const now = new Date();
      const logicalToday = getLogicalDate(now);
      const isLogicalToday = dateSQL === formatDateLocal(logicalToday);

      if (isLogicalToday || (nightNow && Date.now() <= nightEndsAt)) {
        const lastP = userPunches[userPunches.length - 1];
        const pTimeStr = lastP.device_time;
        const type = userPunches.length % 2 !== 0 ? 'entrée' : 'sortie';
        const msgKey = `PUNCH_LOG:${user.id}_${pTimeStr}`;

        // Use the Set instead of a query
        const exists = Array.from(notificationMessages).some((m: string) => m.includes(msgKey));
        if (!exists) {
          const finalUid = user.id || user.user_id;
          // defer creation to ensure order
          pendingNotifications.push({
            type: 'pointage',
            title: `Pointage ${type}`,
            message: `${user.username} a pointé son ${type} à ${formatTime(pTimeStr)}. [REF:${msgKey}]`,
            userId: finalUid,
            userDone: "Machine ZKTeco",
            url: `/attendance?userId=${finalUid}&date=${dateSQL}`,
            timestamp: pTimeStr
          });
          notificationMessages.add(`[REF:${msgKey}]`); // Add to local set to avoid duplicates in same run
        }
      }

      const firstP = userPunches[0];
      const firstD = parseMachineDate(firstP.device_time);
      const sTypeUpper = (shiftType || "").toUpperCase();
      const firstHour = getTunisiaHour(firstD);
      if (firstHour >= 14) {
        shiftType = "Soir";
      } else if (firstHour < 14 && sTypeUpper === "SOIR") {
        shiftType = "Matin";
      }
    }

    // MODE COUPURE LOGIC
    // (using already fetched 'schedule' and 'user' record)
    const isCoupure = (!!schedule?.is_coupure) || (!!user.is_coupure);
    let coupureP1In = null, coupureP1Out = null, coupureP2In = null, coupureP2Out = null;

    if (isCoupure && userPunches.length > 0) {
      // For coupure (split shift), we expect 4 punches: P1_in, P1_out, P2_in, P2_out
      // Assign punches sequentially rather than by time cutoff for more reliable pairing
      // Punches are already sorted chronologically

      if (userPunches.length >= 1) {
        coupureP1In = formatTime(userPunches[0].device_time);
      }
      if (userPunches.length >= 2) {
        coupureP1Out = formatTime(userPunches[1].device_time);
      }
      if (userPunches.length >= 3) {
        coupureP2In = formatTime(userPunches[2].device_time);
      }
      if (userPunches.length >= 4) {
        coupureP2Out = formatTime(userPunches[3].device_time);
      }
    }

    let isAbsent = false;
    let isRetard = false;
    let reason = "";
    let calculatedRetardMins = 0;

    const todayNow = new Date();
    const currentLogicalDate = getLogicalDate(todayNow);
    const isPastDay = logicalDay.getTime() < currentLogicalDate.getTime();

    if (shiftType !== "Repos") {
      if (isChef(user)) {
        let totalRetard = 0;
        const shift1Start = new Date(`${dateSQL}T11:00:00.000+01:00`);
        const shift2Start = new Date(`${dateSQL}T19:00:00.000+01:00`);

        const p1 = userPunches.find((p: any) => {
          const d = parseMachineDate(p.device_time);
          const h = getTunisiaHour(d);
          return h >= 4 && h < 15;
        });
        if (p1) {
          const d1 = parseMachineDate(p1.device_time);
          if (d1 > shift1Start) {
            const diff = Math.floor((d1.getTime() - shift1Start.getTime()) / 60000);
            if (diff > 0) totalRetard += diff;
          }
        }

        const p2 = userPunches.find((p: any) => {
          const d = parseMachineDate(p.device_time);
          const h = getTunisiaHour(d);
          return h >= 16;
        });
        if (p2) {
          const d2 = parseMachineDate(p2.device_time);
          if (d2 > shift2Start) {
            const diff = Math.floor((d2.getTime() - shift2Start.getTime()) / 60000);
            if (diff > 0) totalRetard += diff;
          }
        }

        if (totalRetard > 0) {
          isRetard = true;
          reason = formatDuration(totalRetard);
          calculatedRetardMins = totalRetard;
        }

        if (userPunches.length === 0) {
          const cutOffTime = new Date(logicalDay);
          cutOffTime.setHours(23, 0, 0, 0);
          if (rules.autoAbsence.on && (isPastDay || todayNow > cutOffTime)) {
            isAbsent = true;
            reason = "Absence injustifiée (Chef)";
          }
        }
      }

      if (isCoupure && !isChef(user)) {
        // Evaluate 2-part lateness
        const s_p1_in = schedule?.p1_in || "08:00";
        const s_p2_in = schedule?.p2_in || "14:00";

        let totalRetard = 0;

        // P1 Lateness
        if (coupureP1In) {
          const shiftStartTime = new Date(`${dateSQL}T${s_p1_in}:00.000+01:00`);
          const punchTime = new Date(`${dateSQL}T${coupureP1In}:00.000+01:00`);
          if (punchTime > shiftStartTime) {
            totalRetard += Math.floor((punchTime.getTime() - shiftStartTime.getTime()) / 60000);
          }
        }

        // P2 Lateness
        if (coupureP2In) {
          const shiftStartTime = new Date(`${dateSQL}T${s_p2_in}:00.000+01:00`);
          const punchTime = new Date(`${dateSQL}T${coupureP2In}:00.000+01:00`);
          if (punchTime > shiftStartTime) {
            totalRetard += Math.floor((punchTime.getTime() - shiftStartTime.getTime()) / 60000);
          }
        }

        if (totalRetard > 0) {
          isRetard = true;
          reason = formatDuration(totalRetard);
          calculatedRetardMins = totalRetard;
        }

        // Absence check for Coupure
        if (userPunches.length === 0) {
          if (rules.autoAbsence.on && (isPastDay || todayNow > new Date(`${dateSQL}T12:00:00.000+01:00`))) {
            isAbsent = true;
            reason = "Absence injustifiée (Coupure)";
          }
        }
      }

      // Mutual presence score check for ALL coupure users (including Chefs)
      if (isCoupure && userPunches.length > 0) {
        let presenceScore = 0;
        if (coupureP1In) presenceScore += 0.5;
        if (coupureP2In) presenceScore += 0.5;

        if (presenceScore < 1 && isPastDay) {
          if (presenceScore === 0) {
            isAbsent = true;
          } else {
            if (!coupureP1In) reason = (reason ? reason + " + " : "") + "P1 Absent";
            if (!coupureP2In) reason = (reason ? reason + " + " : "") + "P2 Absent";
          }
        }
      }

      // MODE FIXE LOGIC
      const isFixed = (!!schedule?.is_fixed) || (!!user.is_fixed) || hasOwnHours(schedule);
      if (isFixed && !isCoupure && !isChef(user)) {
        const s_fixed_in = schedule?.[`${dayCol}_in`] || schedule?.fixed_in || "08:00";
        const s_fixed_out = schedule?.[`${dayCol}_out`] || schedule?.fixed_out || "17:00";

        if (userPunches.length === 0) {
          const shiftStartTimeAbs = new Date(`${dateSQL}T${s_fixed_in}:00.000+01:00`);
          const thresholdTime = new Date(shiftStartTimeAbs.getTime() + rules.autoAbsence.afterMinutes * 60000);

          if (rules.autoAbsence.on && (isPastDay || todayNow > thresholdTime)) {
            isAbsent = true;
            reason = `Absence injustifiée (Fixe @ ${s_fixed_in})`;
          }
        } else {
          const firstP = userPunches[0];
          const firstD = parseMachineDate(firstP.device_time);
          const shiftStartTime = new Date(`${dateSQL}T${s_fixed_in}:00.000+01:00`);
          // Night post with a single punch hours after the start: it is the exit, the entry was not punched.
          const entryMissing = !!nightNow && userPunches.length === 1 && nightLoneExit(firstD.getTime(), dayBase, nightNow);

          if (entryMissing) {
            reason = "Pointage d'entrée manquant";
          } else if (firstD > shiftStartTime) {
            const diffMs = firstD.getTime() - shiftStartTime.getTime();
            const diffMins = Math.floor(diffMs / 60000);
            if (diffMins > 0) {
              isRetard = true;
              reason = formatDuration(diffMins);
              calculatedRetardMins = diffMins;
            }
          }

          if (!entryMissing && (nightNow ? todayNow.getTime() > nightEndsAt : isPastDay) && userPunches.length === 1) {
            // The lateness stays counted: forgetting the exit does not erase it.
            reason = isRetard ? `${reason} · sortie non pointée` : "Pointage de sortie manquant";
          }
        }
      }

      if (!isCoupure && !isFixed && !isChef(user)) {
        const sTypeUpper = (shiftType || "").toUpperCase();
        let startHour = 7;
        if (sTypeUpper === "SOIR") startHour = 16;


        const shiftStartTime = new Date(`${dateSQL}T${String(startHour).padStart(2, "0")}:00:00.000+01:00`);

        if (userPunches.length === 0) {
          const isMatinOrDoublage = sTypeUpper === "MATIN" || sTypeUpper === "DOUBLAGE";
          const shiftStartHour = isMatinOrDoublage ? 7 : 16;
          const shiftStartMin = 0;
          const shiftStartTimeAbs = new Date(`${dateSQL}T${String(shiftStartHour).padStart(2, "0")}:00:00.000+01:00`);

          // Threshold of 30 minutes late to consider auto-absent
          const thresholdTime = new Date(shiftStartTimeAbs.getTime() + rules.autoAbsence.afterMinutes * 60000);

          const shiftEndHour = isMatinOrDoublage ? 16 : 23;
          const shiftEndTime = new Date(logicalDay);
          shiftEndTime.setHours(shiftEndHour, 0, 0, 0);

          if (rules.autoAbsence.on && (isPastDay || todayNow > thresholdTime)) {
            isAbsent = true;
            reason = "Absence injustifiée";
          }
        } else {
          const firstP = userPunches[0];
          const firstD = parseMachineDate(firstP.device_time);

          if (firstD > shiftStartTime) {
            const diffMs = firstD.getTime() - shiftStartTime.getTime();
            const diffMins = Math.floor(diffMs / 60000);

            if (diffMins > 0) {
              isRetard = true;
              reason = formatDuration(diffMins);
              calculatedRetardMins = diffMins;
            }
          }

          if (isPastDay && userPunches.length === 1) {
            reason = isRetard ? `${reason} · sortie non pointée` : "Pointage de sortie manquant";
          }
        }
      }
    }

    if (unplannedDay && isRetard && !isAbsent) {
      isRetard = false;
      calculatedRetardMins = 0;
      reason = "";
    }

    // Tolerance: a lateness of a few minutes is forgiven when the rule is on.
    let latenessForgiven = false;
    if (rules.tolerance.on && isRetard && !isAbsent && calculatedRetardMins <= rules.tolerance.minutes) {
      isRetard = false;
      calculatedRetardMins = 0;
      reason = "";
      latenessForgiven = true;
    }

    // A day kept as stored (earlier week without its planning) is handled like a day corrected by hand.
    const isFrozen = frozenUsers.has(userIdNum);
    const isManuallyUpdated = updatedFlagsMap.get(userIdNum) === true || isFrozen;

    // Determine state and reasons...
    // Only update tables if NOT manually updated
    if (!isManuallyUpdated) {
      // ALWAYS clear potential conflictual records first.
      // This ensures if a user moves TO Repos, their old "Absent" record is cleared.
      // Only the lines written by the calculation are replaced: a line typed by a person stays.
      await pool.query('DELETE FROM public.absents WHERE user_id = $1 AND date = $2 AND auto = TRUE', [user.id, dateSQL]);
      await pool.query('DELETE FROM public.retards WHERE date::date = $1 AND user_id = $2 AND auto = TRUE', [dateSQL, user.id]);

      if (shiftType !== "Repos") {
        if (isAbsent) {
          await pool.query(`
              INSERT INTO public.absents(user_id, username, date, type, reason, auto) 
              VALUES($1, $2, $3, $4, $5, TRUE)
              ON CONFLICT (user_id, date) DO NOTHING
            `, [user.id, user.username, dateSQL, "Absence", reason]);
        } else if (isRetard) {
          const punchTime = userPunches[0].device_time;
          await pool.query(`
              INSERT INTO public.retards(user_id, username, date, reason, auto) 
              VALUES($1, $2, $3, $4, TRUE)
              ON CONFLICT (user_id, (date::date)) DO NOTHING
            `, [user.id, user.username, punchTime, reason]);
        }
      }
    }

    // FINAL PAYROLL TABLE UPDATE
    const userAbsentsForPay = absentsMap.get(userIdNum) || [];

    let currentAbsent = userAbsentsForPay.sort((a: any, b: any) => {
      const order: any = { 'Présent': 1, 'Justifié': 2, 'Injustifié': 3, 'Mise à pied': 4 };
      return (order[a.type] || 5) - (order[b.type] || 5);
    })[0];


    const currentRetard = retardsMap.get(userIdNum);

    let retardMins = calculatedRetardMins;
    // Only fallback to DB record if we DIDN'T calculate a retard in this run
    if (!isRetard && currentRetard) {
      const m = currentRetard.reason || "";
      if (m.includes("h")) {
        const hMatch = m.match(/(\d+)h/);
        const minMatch = m.match(/(\d+)m/);
        const h = hMatch ? parseInt(hMatch[1]) : 0;
        const mins = minMatch ? parseInt(minMatch[1]) : 0;
        retardMins = h * 60 + mins;
      } else {
        const match = m.match(/(\d+)/);
        retardMins = match ? parseInt(match[1]) : 0;
      }
    }

    const isPresentType = (type: string) => {
      const t = (type || "").toLowerCase().trim();
      return t === "présent" || t === "present" || t === "justifié" || t === "justifie";
    };
    const isAbsentType = (type: string) => {
      const t = (type || "").toLowerCase().trim();
      const deduct = ['absence', 'absent', 'injustifié', 'injustifie', 'non justifié', 'non justifie', 'mise à pied', 'mise a pied', 'injustice'];
      return deduct.includes(t);
    };

    const userExtras = extrasMap.get(userIdNum) || [];
    let dayExtra = 0;
    let dayPrime = 0;
    let dayInfraction = 0;
    let hasManualInfraction = false;

    userExtras.forEach((r: any) => {
      const motif = (r.motif || "").toLowerCase();
      if (motif.startsWith("prime")) dayPrime += parseFloat(r.montant || 0);
      else if (motif.startsWith("infraction")) {
        dayInfraction += parseFloat(r.montant || 0);
        hasManualInfraction = true;
      }
      else dayExtra += parseFloat(r.montant || 0);
    });

    // Priority: use NEWLY calculated values if we have punches or an auto-detected status
    let finalPresent = 0;
    if (userPunches.length > 0) {
      if (isCoupure) {
        let presenceScore = 0;
        if (coupureP1In) presenceScore += 0.5;
        if (coupureP2In) presenceScore += 0.5;
        finalPresent = presenceScore;
      } else {
        finalPresent = 1;
      }
    }

    // Manual or Auto overlays
    if (shiftType === "Repos") finalPresent = 0;
    if (isAbsent) finalPresent = 0;

    // overlay from absents table (manual overrides)
    if (currentAbsent && (isAbsentType(currentAbsent.type) || isPresentType(currentAbsent.type))) {
      // Only let the DB record override if we HAVE NO punches or if it's a specific manual type like Mise a pied
      const isManualOverrideType = currentAbsent.type === 'Mise à pied' || currentAbsent.type === 'Chômage' || currentAbsent.type === 'Accident';
      if (userPunches.length === 0 || isManualOverrideType) {
        if (isAbsentType(currentAbsent.type)) finalPresent = 0;
        else finalPresent = 1;
      }
    }

    // Final Remark prioritization
    let finalRemark: string | null = (isAbsent || isRetard) ? reason : (reason || null);
    // An absence typed by a person explains the day better than the automatic wording.
    if (currentAbsent && userPunches.length === 0 && (currentAbsent.reason || currentAbsent.type)) finalRemark = currentAbsent.reason || currentAbsent.type;

    // Explicitly set Repos as remark if applicable
    if (shiftType === "Repos" && userPunches.length === 0) {
      finalRemark = "Repos";
    }

    if (!finalRemark) {
      finalRemark = currentRetard?.reason || currentAbsent?.reason || null;
    }

    const fineMinutes = isManuallyUpdated ? Number(storedDay.get(userIdNum)?.retard || 0) : retardMins;
    let autoInfraction = (rules.fine.on && fineMinutes > rules.fine.afterMinutes) ? rules.fine.amount : 0;
    const totalAdvance = advancesMap.get(userIdNum) || 0;
    let dayDoublage = doublagesMap.get(userIdNum) || 0;

    const miseAPiedRecord = userAbsentsForPay.find((a: any) => a.type === 'Mise à pied');
    let miseAPiedDays = 0;
    if (miseAPiedRecord) {
      const match = miseAPiedRecord.reason?.match(/(\d+(\.\d+)?)\s*jour/i);
      miseAPiedDays = match ? parseFloat(match[1]) : 1;
    }

    // Only apply Auto Infraction if NO manual infraction overrides exist
    if (!hasManualInfraction) {
      dayInfraction += autoInfraction;
    }
    // Ensure non-negative
    dayInfraction = Math.max(0, dayInfraction);

    // Calculate clock_in and clock_out from punches
    let clockIn = null;
    let clockOut = null;
    if (userPunches.length > 0) {
      clockIn = formatTime(userPunches[0].device_time);
      if (userPunches.length > 1) {
        clockOut = formatTime(userPunches[userPunches.length - 1].device_time);
      }
    }

    // Entry and exit are what the pointeuse recorded, nothing else: a missing exit stays empty and a
    // day without any punch (justified absence, day declared present) shows no hours. Planned hours
    // were written here before, which looked like real punches in the reports.

    // Even if it's the current day, if it's manually updated, we should be careful.
    // However, for the current day, we prioritize live data from ZK machine.

    const isManuallyUpdatedInDB = !!updatedFlagsMap.get(userIdNum);
    const forceUpdated = isManuallyUpdatedInDB; // an extra no longer freezes the day's pointage

    if (isFrozen) {
      // Earlier week without its own planning: the pointage already stored is written back unchanged (only the money of the day is refreshed).
      const kept = storedDay.get(userIdNum);
      return {
        finalPresent: Number(kept.present || 0), totalAdvance, dayExtra, dayPrime, dayInfraction, dayDoublage,
        miseAPiedDays: Number(kept.mise_a_pied || 0), retardMins: Number(kept.retard || 0), finalRemark: kept.remarque ?? null,
        userId: user.id, dateSQL, username: user.username, clockIn: kept.clock_in ?? null, clockOut: kept.clock_out ?? null, forceUpdated, punchList,
        coupureP1In: kept.p1_in ?? null, coupureP1Out: kept.p1_out ?? null, coupureP2In: kept.p2_in ?? null, coupureP2Out: kept.p2_out ?? null
      };
    }

    return {
      finalPresent, totalAdvance, dayExtra, dayPrime, dayInfraction, dayDoublage, miseAPiedDays, retardMins, finalRemark,
      userId: user.id, dateSQL, username: user.username, clockIn, clockOut, forceUpdated, punchList,
      coupureP1In, coupureP1Out, coupureP2In, coupureP2Out
    };
  }));

  // BATCH UPDATE PAYROLL TABLE
  if (usersData.length > 0) {
    const val = (key: string) => usersData.map((d: any) => d[key]);
    await pool.query(
      `INSERT INTO public."${payrollTableName}"(
        present, acompte, extra, prime, infraction, doublage, mise_a_pied, retard, remarque,
        user_id, date, username, clock_in, clock_out, updated, p1_in, p1_out, p2_in, p2_out, punches
      )
      SELECT * FROM unnest(
        $1::float[], $2::float[], $3::float[], $4::float[], $5::float[], $6::float[], $7::float[], $8::int[], $9::text[],
        $10::int[], $11::date[], $12::text[], $13::text[], $14::text[], $15::boolean[], $16::text[], $17::text[], $18::text[], $19::text[], $20::text[]
      )
      ON CONFLICT(user_id, date) DO UPDATE SET
        present = CASE 
          WHEN public."${payrollTableName}".updated = TRUE THEN public."${payrollTableName}".present 
          WHEN EXCLUDED.remarque = 'Repos' THEN 0 
          ELSE EXCLUDED.present 
        END,
        acompte = EXCLUDED.acompte,
        extra = EXCLUDED.extra,
        prime = EXCLUDED.prime,
        infraction = EXCLUDED.infraction,
        doublage = EXCLUDED.doublage,
        mise_a_pied = CASE 
          WHEN public."${payrollTableName}".updated = TRUE THEN public."${payrollTableName}".mise_a_pied 
          WHEN EXCLUDED.remarque = 'Repos' THEN 0 
          ELSE EXCLUDED.mise_a_pied 
        END,
        retard = CASE 
          WHEN public."${payrollTableName}".updated = TRUE THEN public."${payrollTableName}".retard 
          WHEN EXCLUDED.remarque = 'Repos' THEN 0 
          ELSE EXCLUDED.retard 
        END,
        remarque = CASE 
          WHEN public."${payrollTableName}".updated = TRUE THEN public."${payrollTableName}".remarque 
          WHEN EXCLUDED.remarque = 'Repos' THEN 'Repos' 
          ELSE EXCLUDED.remarque 
        END,
        clock_in = CASE WHEN public."${payrollTableName}".updated = TRUE THEN public."${payrollTableName}".clock_in ELSE EXCLUDED.clock_in END,
        clock_out = CASE WHEN public."${payrollTableName}".updated = TRUE THEN public."${payrollTableName}".clock_out ELSE EXCLUDED.clock_out END,
        updated = CASE WHEN EXCLUDED.updated = TRUE THEN TRUE ELSE public."${payrollTableName}".updated END,
        p1_in = EXCLUDED.p1_in,
        p1_out = EXCLUDED.p1_out,
        p2_in = EXCLUDED.p2_in,
        p2_out = EXCLUDED.p2_out,
        punches = EXCLUDED.punches`,
      [
        val('finalPresent'), val('totalAdvance'), val('dayExtra'), val('dayPrime'), val('dayInfraction'), val('dayDoublage'), val('miseAPiedDays'), val('retardMins'), val('finalRemark'),
        val('userId'), val('dateSQL'), val('username'), val('clockIn'), val('clockOut'), val('forceUpdated'),
        val('coupureP1In'), val('coupureP1Out'), val('coupureP2In'), val('coupureP2Out'), val('punchList')
      ]
    );
  }

  // flush accumulated notifications sorted by time ASC (so earliest gets lowest ID, latest gets highest ID)
  if (pendingNotifications.length > 0) {
    pendingNotifications.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    for (const n of pendingNotifications) {
      await createNotification(n.type, n.title, n.message, n.userId, n.userDone, n.url, n.timestamp);
    }
  }

  invalidateCache();
}

/**
 * Automatically re-sync historical data for the current month when 
 * critical settings (is_coupure, schedule) are changed.
 */
async function syncUserMonthAutomatically(userId: string) {
  try {
    const now = getLogicalDate(new Date());
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const currentDay = now.getDate();

    // Sequential sync from start of month up to today
    for (let d = 1; d <= currentDay; d++) {
      const dStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      await recomputePayrollForDate(dStr, userId);
    }
  } catch (err) {
    console.error("Auto-sync error for user:", userId, err);
  }
}

// One-time migration to add clock_in and clock_out columns to all existing payroll tables
async function migrateAllPayrollTables() {
  try {
    // Get all tables that match the pattern paiecurrent_YYYY_MM
    const tablesRes = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      AND table_name LIKE 'paiecurrent_%'
    `);

    for (const row of tablesRes.rows) {
      const tableName = row.table_name;
      try {
        await pool.query(`ALTER TABLE public.\"${tableName}\" ADD COLUMN IF NOT EXISTS clock_in VARCHAR(50)`);
        await pool.query(`ALTER TABLE public.\"${tableName}\" ADD COLUMN IF NOT EXISTS clock_out VARCHAR(50)`);
        await pool.query(`ALTER TABLE public.\"${tableName}\" ADD COLUMN IF NOT EXISTS updated BOOLEAN DEFAULT FALSE`);
      } catch (err) {
        console.error(`Error migrating table ${tableName}:`, err);
      }
    }
  } catch (err) {
    console.error("Migration error:", err);
  }
}

// Run migration on startup
migrateAllPayrollTables().then(() => {
}).catch(err => {
  console.error("Migration failed:", err);
});

const resolvers: any = {
  Query: {
    getModules: async () => listModules(),
    getModuleLicenses: async () => listLicenses(),
    getInstallationInfo: async () => {
      const installationId = await getInstallationId();
      const c = await pool.query('SELECT COUNT(*)::int AS n FROM public.users');
      return { installationId, employeeCount: c.rows[0].n };
    },
    getUserSchedule: async (_: any, { userId }: { userId: string }) => {
      const res = await pool.query('SELECT * FROM public.user_schedules WHERE user_id = $1', [userId]);
      if (res.rows.length === 0) return null;
      return res.rows[0];
    },
    getUsers: async () => {
      const res = await pool.query('SELECT id, username, role, status, zktime_id, "département" as departement, email, phone, cin, base_salary, photo, is_blocked, permissions, nbmonth FROM public.users ORDER BY id ASC');
      return res.rows.map((u: any) => ({
        ...u,
        base_salary: parseFloat(u.base_salary || 0)
      }));
    },
    getAllSchedules: async () => {
      const res = await pool.query(`
        SELECT s.*, u.id as user_id, u.username, u."département" as departement, u.photo
        FROM public.users u
        LEFT JOIN public.user_schedules s ON u.id = s.user_id
        WHERE u.is_blocked = FALSE
        ORDER BY u."département" ASC, u.username ASC
      `);
      return res.rows;
    },
    getUser: async (_: any, { id }: { id: string }) => {
      const res = await pool.query(`
        SELECT u.id, u.username, u.role, u.status, u.zktime_id, u."département" as departement, u.email, u.phone, u.cin, u.base_salary, u.photo, u.is_blocked, u.permissions, u.nbmonth, s.is_coupure
        FROM public.users u
        LEFT JOIN public.user_schedules s ON u.id = s.user_id
        WHERE u.id = $1
      `, [id]);
      const row = res.rows[0];
      if (!row) return null;
      return {
        ...row,
        base_salary: parseFloat(row.base_salary || 0),
        is_blocked: !!row.is_blocked,
        permissions: typeof row.permissions === 'object' ? JSON.stringify(row.permissions) : row.permissions
      };
    },
    getLogins: async () => {
      // 1. Get everyone from logins (include full_name for block status)
      const loginsRes = await pool.query(`
        SELECT l.id as login_id, l.username, l.role, l.permissions, l.full_name, u.id as user_id, u.photo, u."département" as departement
        FROM public.logins l
        LEFT JOIN public.users u ON l.username = u.username
      `);

      // 2. Get everyone from users who is manager/admin but might not be in logins
      const usersRes = await pool.query(`
        SELECT u.id as user_id, u.username, u.role, u.photo, u."département" as departement, u.permissions
        FROM public.users u
        WHERE u.role IN ('manager', 'admin')
      `);

      const consolidated: any[] = [];
      const seenUsernames = new Set();

      // Prioritize logins
      loginsRes.rows.forEach((r: any) => {
        consolidated.push({
          id: `login-${r.login_id}`,
          username: r.username,
          role: r.role,
          permissions: typeof r.permissions === 'object' ? JSON.stringify(r.permissions) : r.permissions,
          photo: r.photo,
          departement: r.departement,
          status: 'Active',
          full_name: r.full_name || null
        });
        seenUsernames.add(r.username);
      });

      // Add users who don't have a login yet
      usersRes.rows.forEach((r: any) => {
        if (!seenUsernames.has(r.username)) {
          consolidated.push({
            id: `user-${r.user_id}`,
            username: r.username,
            role: r.role,
            permissions: typeof r.permissions === 'object' ? JSON.stringify(r.permissions) : r.permissions,
            photo: r.photo,
            departement: r.departement,
            status: 'Active',
            full_name: null
          });
        }
      });

      return consolidated;
    },
    getCinCard: async (_: any, { userId }: { userId: string }) => {
      const res = await pool.query(`
        SELECT id, user_id, cin_photo_front, cin_photo_back, uploaded_at
        FROM public.cardcin
        WHERE user_id = $1
      `, [userId]);
      return res.rows[0] || null;
    },
    getUserPhoto: async (_: any, { userId }: { userId: string }) => {
      const res = await pool.query('SELECT id, photo FROM public.users WHERE id = $1', [userId]);
      return res.rows[0];
    },
    getAdvances: async (_: any, { filter, month }: { filter?: string, month?: string }) => {
      const cacheKey = `getAdvances:${filter || 'all'}:${month || 'all'}`;
      const cached = getCached(cacheKey);
      if (cached) return cached;

      let q = 'SELECT * FROM public.avances';
      const conditions = [];
      const params = [];

      if (filter) {
        conditions.push(`statut = $${params.length + 1} `);
        params.push(filter);
      }

      if (month && month.includes('_')) {
        const [year, monthNum] = month.split('_');
        const start = `${year}-${monthNum}-01`;
        const end = formatDateLocal(new Date(parseInt(year, 10), parseInt(monthNum, 10), 1));
        conditions.push(`date >= $${params.length + 1} AND date < $${params.length + 2}`);
        params.push(start, end);
      } else if (month) {
        conditions.push(`month = $${params.length + 1} `);
        params.push(month);
      }

      if (conditions.length > 0) {
        q += ' WHERE ' + conditions.join(' AND ');
      }

      q += ' ORDER BY date DESC';
      const res = await pool.query(q, params);
      const results = res.rows.map((r: any) => ({
        ...r,
        montant: parseFloat(r.montant || 0),
        // Use local format to avoid UTC shift
        date: formatDateLocal(r.date)
      }));

      setCache(cacheKey, results, 60000); // 1 minute cache



      return results;
    },
    getRetards: async (_: any, { date, startDate, endDate }: { date?: string, startDate?: string, endDate?: string }) => {
      let q = 'SELECT * FROM public.retards';
      const params: any[] = [];

      if (date) {
        q += ' WHERE date::date = $1::date';
        params.push(date);
      } else if (startDate && endDate) {
        q += ' WHERE date::date BETWEEN $1::date AND $2::date';
        params.push(startDate, endDate);
      }

      q += ' ORDER BY date DESC';
      const res = await pool.query(q, params);
      return res.rows.map((r: any) => ({
        ...r,
        date: formatDateTimeLocal(r.date)
      }));
    },
    getAbsents: async (_: any, { date, startDate, endDate }: { date?: string, startDate?: string, endDate?: string }) => {
      let q = 'SELECT * FROM public.absents';
      const params: any[] = [];

      if (date) {
        q += ' WHERE date::date = $1::date';
        params.push(date);
      } else if (startDate && endDate) {
        q += ' WHERE date::date BETWEEN $1::date AND $2::date';
        params.push(startDate, endDate);
      }

      q += ' ORDER BY date DESC';
      const res = await pool.query(q, params);
      return res.rows.map((r: any) => ({
        ...r,
        date: formatDateTimeLocal(r.date)
      }));
    },
    getNotifications: async (_: any, { userId, limit, excludeMachine, onlyMachine }: { userId?: string, limit?: number, excludeMachine?: boolean, onlyMachine?: boolean }) => {
      try {
        await ensureNotificationsTable();
        let q = 'SELECT id, type, title, message, timestamp, read, user_id, user_done as "userDone", url FROM public.notifications';
        const params = [];
        const conditions = [];

        if (userId) {
          conditions.push(`(user_id = $${params.length + 1} OR user_id IS NULL)`);
          params.push(userId);
        }

        // Filter by machine notifications
        if (excludeMachine) {
          conditions.push(`(user_done != 'Machine ZKTeco' OR user_done IS NULL)`);
        } else if (onlyMachine) {
          conditions.push(`user_done = 'Machine ZKTeco'`);
        }

        if (conditions.length > 0) {
          q += ' WHERE ' + conditions.join(' AND ');
        }

        q += ' ORDER BY id DESC';
        if (limit) {
          q += ` LIMIT ${limit}`;
        } else {
          q += ` LIMIT 50`;
        }
        const res = await pool.query(q, params);
        return res.rows.map((r: any) => {
          let url = r.url;
          // Robust Fallback for old notifications
          if (!url) {
            if (r.type === 'pointage') url = `/attendance?userId=${r.user_id || ''}`;
            else if (r.type === 'system') url = `/employees?userId=${r.user_id || ''}`;
            else if (r.type === 'schedule') url = `/calendar/all?userId=${r.user_id || ''}`;
            else if (r.type === 'avance') url = `/advances?userId=${r.user_id || ''}`;
            else if (r.type === 'payment') url = `/payroll`;
            else url = '/';
          }

          let finalIso = null;
          if (r.timestamp) {
            const d = new Date(r.timestamp);
            const pad = (n: number) => String(n).padStart(2, '0');
            // Force interpretation as Tunis Time (+01:00)
            // We use getHours() etc from the server-parsed date which represents the 'face value' of the DB timestamp
            const Y = d.getFullYear();
            const M = pad(d.getMonth() + 1);
            const D = pad(d.getDate());
            const h = pad(d.getHours());
            const m = pad(d.getMinutes());
            const s = pad(d.getSeconds());
            finalIso = `${Y}-${M}-${D}T${h}:${m}:${s}.000+01:00`;
          }

          return {
            ...r,
            timestamp: finalIso,
            url
          };
        });
      } catch (e) {
        console.error("Error fetching notifications:", e);
        return [];
      }
    },
    getExtras: async (_: any, { month, startDate, endDate }: { month?: string, startDate?: string, endDate?: string }) => {
      let q = 'SELECT * FROM public.extras';
      const params: any[] = [];

      if (startDate && endDate) {
        q += ' WHERE date_extra::date >= $1::date AND date_extra::date <= $2::date';
        params.push(startDate, endDate);
      } else if (month) {
        const [year, monthNum] = month.split('_');
        const start = `${year}-${monthNum}-01`;
        const end = formatDateLocal(new Date(parseInt(year, 10), parseInt(monthNum, 10), 1));
        q += " WHERE date_extra >= $1 AND date_extra < $2";
        params.push(start, end);
      }

      q += ' ORDER BY date_extra DESC';
      const res = await pool.query(q, params);
      return res.rows.map((r: any) => ({
        ...r,
        montant: parseFloat(r.montant || 0),
        date_extra: formatDateTimeLocal(r.date_extra)
      }));
    },
    getDoublages: async (_: any, { month, startDate, endDate }: any) => {
      let q = 'SELECT * FROM public.doublages WHERE 1=1';
      const params = [];
      if (month) {
        const [year, monthNum] = month.split('_');
        const start = `${year}-${monthNum}-01`;
        const end = formatDateLocal(new Date(parseInt(year, 10), parseInt(monthNum, 10), 1));
        q += ` AND date >= $${params.length + 1} AND date < $${params.length + 2}`;
        params.push(start, end);
      }
      if (startDate) {
        q += ` AND date >= $${params.length + 1}`;
        params.push(startDate);
      }
      if (endDate) {
        q += ` AND date <= $${params.length + 1}`;
        params.push(endDate);
      }
      q += ' ORDER BY date DESC';
      const res = await pool.query(q, params);
      return res.rows.map((r: any) => ({
        ...r,
        montant: parseFloat(r.montant || 0),
        date: formatDateTimeLocal(r.date)
      }));
    },
    login: async (_: any, { username, password }: any, context: any) => {
      try {
        // Passwords are hashed; the server session (cookie) is opened by POST /api/admin/espace/session.
        const found = await verifyLogin(username, password, context.address || "local");
        if (found === "wait") {
          return { success: false, message: "Trop de tentatives. Réessayez dans 15 minutes.", user: null, token: null }
        }
        if (found === "blocked") {
          return { success: false, message: "Compte bloqué. Veuillez contacter l'administrateur.", user: null, token: null }
        }
        if (found) {
          const user = found;

          return {
            success: true,
            message: "Login successful",
            user: {
              id: user.id,
              name: user.username,
              username: user.username,
              role: user.role,
              email: `${user.username}@gestion.com`, // mock email
              status: 'Active',
              permissions: typeof user.permissions === 'object' ? JSON.stringify(user.permissions) : user.permissions,
              full_name: user.full_name || null
            },
            token: null
          }
        } else {
          return { success: false, message: "Invalid credentials", user: null, token: null }
        }
      } catch (e) {
        console.error(e);
        return { success: false, message: "Server error", user: null, token: null }
      }
    },
    checkUserBlocked: async (_: any, { username }: { username: string }) => {
      try {
        const res = await pool.query("SELECT full_name FROM logins WHERE username ILIKE $1", [username]);
        if (res.rows.length > 0) {
          return res.rows[0].full_name?.toLowerCase() === 'block';
        }
        return false;
      } catch (e) {
        console.error(e);
        return false;
      }
    },
    getPayroll: async (_: any, { month, userId }: { month: string, userId?: string }) => {
      const rules = await getPointageRules();
      const cacheKey = `getPayroll:${month}:${userId || 'all'}`;
      // Short-lived cache; every write calls invalidateCache() so this stays fresh.
      const cached = getCached(cacheKey);
      if (cached) return cached;

      await initializePayrollTable(month);
      const tableName = `paiecurrent_${month}`;
      try {
        let q = `SELECT * FROM public."${tableName}"`;
        const params = [];
        if (userId) {
          q += ` WHERE user_id = $1`;
          params.push(userId);
        }
        q += ` ORDER BY date ASC`;
        const res = await pool.query(q, params);

        // Fetch real-time Advances and Extras to overlay
        const [year, monthNum] = month.split('_');
        const start = `${year}-${monthNum}-01`;
        const endDay = new Date(parseInt(year), parseInt(monthNum), 1);
        const end = endDay.toISOString().split('T')[0];

        const [resAdvances, resExtras, resAbsents, resRetards, resDoublages] = await Promise.all([
          pool.query(`SELECT * FROM public.avances WHERE date >= $1 AND date < $2 ${userId ? `AND user_id = $3` : ''}`, userId ? [start, end, userId] : [start, end]),
          pool.query(`SELECT * FROM public.extras WHERE date_extra >= $1 AND date_extra < $2 ${userId ? `AND user_id = $3` : ''}`, userId ? [start, end, userId] : [start, end]),
          pool.query(`SELECT * FROM public.absents WHERE date >= $1 AND date < $2 ${userId ? `AND user_id = $3` : ''}`, userId ? [start, end, userId] : [start, end]),
          pool.query(`SELECT * FROM public.retards WHERE date >= $1 AND date < $2 ${userId ? `AND user_id = $3` : ''}`, userId ? [start, end, userId] : [start, end]),
          pool.query(`SELECT * FROM public.doublages WHERE date >= $1 AND date < $2 ${userId ? `AND user_id = $3` : ''}`, userId ? [start, end, userId] : [start, end])
        ]);

        const advances = resAdvances.rows;
        const extras = resExtras.rows;
        const absents = resAbsents.rows;
        const retards = resRetards.rows;
        const doublages = resDoublages.rows;

        // Pre-group data by userId_date for O(1) lookup
        const advancesMap = new Map<string, any[]>();
        advances.forEach((a: any) => {
          const key = `${a.user_id}_${formatDateLocal(a.date)}`;
          if (!advancesMap.has(key)) advancesMap.set(key, []);
          advancesMap.get(key)!.push(a);
        });

        const extrasMap = new Map<string, any[]>();
        extras.forEach((e: any) => {
          const key = `${e.user_id}_${formatDateLocal(e.date_extra)}`;
          if (!extrasMap.has(key)) extrasMap.set(key, []);
          extrasMap.get(key)!.push(e);
        });

        const absentsMap = new Map<string, any>();
        absents.forEach((a: any) => {
          const key = `${a.user_id}_${formatDateLocal(a.date)}`;
          absentsMap.set(key, a);
        });

        const retardsMap = new Map<string, any>();
        retards.forEach((r: any) => {
          const key = `${r.user_id}_${formatDateLocal(r.date)}`;
          retardsMap.set(key, r);
        });

        const doublagesMap = new Map<string, any[]>();
        doublages.forEach((d: any) => {
          const key = `${d.user_id}_${formatDateLocal(d.date)}`;
          if (!doublagesMap.has(key)) doublagesMap.set(key, []);
          doublagesMap.get(key)!.push(d);
        });

        const results = res.rows.map((r: any) => {
          const dateStr = formatDateLocal(r.date);
          const lookupKey = `${r.user_id}_${dateStr}`;

          // Calculate dynamic totals using pre-grouped maps
          const dayAdvances = advancesMap.get(lookupKey) || [];
          const totalAdvance = dayAdvances.reduce((sum: number, a: any) => sum + parseFloat(a.montant || 0), 0);

          const dayExtras = extrasMap.get(lookupKey) || [];
          let totalExtra = 0;
          let totalPrime = 0;
          let totalInfractionExtra = 0;

          dayExtras.forEach((e: any) => {
            const motif = (e.motif || "").toLowerCase();
            if (motif.startsWith("prime")) totalPrime += parseFloat(e.montant || 0);
            else if (motif.startsWith("infraction")) totalInfractionExtra += parseFloat(e.montant || 0);
            else totalExtra += parseFloat(e.montant || 0);
          });

          const dayDoublages = doublagesMap.get(lookupKey) || [];
          const totalDoublage = dayDoublages.reduce((sum: number, d: any) => sum + parseFloat(d.montant || 0), 0);

          // Build final values - prioritize manual updates
          let finalPresent = r.present;
          let finalRemark = r.remarque;
          let finalRetard = r.retard;
          let finalInfraction = r.infraction || 0;
          let finalMiseAPied = r.mise_a_pied || 0;

          if (!r.updated) {
            // Real-time Absence/Retard overlay - only for auto records
            const dayAbsent = absentsMap.get(lookupKey);
            const dayRetard = retardsMap.get(lookupKey);

            if (dayAbsent) {
              const t = (dayAbsent.type || "").toLowerCase().trim();
              const isPresentType = t === "présent" || t === "present" || t === "justifié" || t === "justifie";
              const isAbsentType = ['absence', 'absent', 'injustifié', 'injustifie', 'non justifié', 'non justifie', 'mise à pied', 'mise a pied', 'injustice'].includes(t);

              if (dayAbsent.reason === "Pointage de sortie manquant") {
                finalPresent = 0;
                finalRemark = "Pointage de sortie manquant";
              } else if (isPresentType) {
                finalPresent = 1;
                finalRemark = dayAbsent.reason || "Présent";
              } else if (isAbsentType) {
                finalPresent = 0;
                finalRemark = dayAbsent.reason || "ABSENT";
              } else {
                finalPresent = r.present;
                finalRemark = dayAbsent.reason || r.remarque;
              }
            } else if (dayRetard) {
              const m = dayRetard.reason || "";
              if (m.includes("h")) {
                const hMatch = m.match(/(\d+)h/);
                const minMatch = m.match(/(\d+)m/);
                const h = hMatch ? parseInt(hMatch[1]) : 0;
                const mins = minMatch ? parseInt(minMatch[1]) : 0;
                finalRetard = h * 60 + mins;
              } else {
                const match = m.match(/(\d+)/);
                finalRetard = match ? parseInt(match[1]) : r.retard;
              }
              finalRemark = dayRetard.reason;
              if (rules.fine.on && finalRetard > rules.fine.afterMinutes && finalInfraction < rules.fine.amount) finalInfraction += rules.fine.amount;
            } else if (r.present === 1 && !r.remarque) {
              finalRemark = null;
            }

            // Mise à pied overlay
            if (dayAbsent && dayAbsent.type === 'Mise à pied') {
              const match = dayAbsent.reason?.match(/(\d+(\.\d+)?)\s*jour/i);
              finalMiseAPied = match ? parseFloat(match[1]) : 1;
            }

            // Append Extras/Primes to remark for auto records only
            let remarkParts: string[] = [];
            if (finalRemark) {
              remarkParts = finalRemark.split(' | ').map((s: string) => s.trim()).filter(Boolean);
            }
            if (dayExtras.length > 0) {
              dayExtras.forEach((e: any) => {
                if (e.motif) {
                  const motif = e.motif.trim();
                  if (!remarkParts.includes(motif)) remarkParts.push(motif);
                }
              });
            }
            finalRemark = remarkParts.length > 0 ? remarkParts.join(' | ') : null;
          }

          return {
            ...r,
            date: dateStr,
            acompte: totalAdvance || r.acompte || 0,
            extra: totalExtra || r.extra || 0,
            prime: totalPrime || r.prime || 0,
            doublage: totalDoublage || r.doublage || 0,
            infraction: Math.max(r.infraction || 0, totalInfractionExtra),
            // Automatic retard penalty is 30 DT when the lateness exceeds 10 min.
            // The frontend uses this to split auto vs manual reliably.
            auto_infraction: (rules.fine.on && finalRetard > rules.fine.afterMinutes) ? rules.fine.amount : 0,
            mise_a_pied: finalMiseAPied,
            present: finalPresent,
            remarque: finalRemark,
            retard: finalRetard
          };
        });

        setCache(cacheKey, results, 60000); // 1 minute cache
        return results;
      } catch (e) {
        console.error("getPayroll error:", e);
        return [];
      }
    },
    getPayrollLogs: async (_: any, { month }: { month: string }) => {
      const cacheKey = `getPayrollLogs:${month}`;
      const cached = getCached(cacheKey);
      if (cached) return cached;

      const tableName = `paiecurrent_${month}`;
      // Only keep log actions whose timestamp falls in this month (YYYY-MM).
      const monthPrefix = month.replace('_', '-'); // e.g. "2026-06"
      try {
        const res = await pool.query(
          `SELECT user_id, username, date, log FROM public."${tableName}" WHERE log IS NOT NULL AND log <> ''`
        );
        const entries: any[] = [];
        for (const row of res.rows) {
          let parsed: any[] = [];
          try { parsed = JSON.parse(row.log); } catch { parsed = []; }
          if (!Array.isArray(parsed)) continue;
          const dateStr = formatDateLocal(row.date);
          for (const e of parsed) {
            // Skip entries not made during the current month (by action timestamp)
            if (e.ts && !String(e.ts).startsWith(monthPrefix)) continue;
            entries.push({
              userId: String(row.user_id),
              username: row.username,
              date: dateStr,
              ts: e.ts || null,
              manager: e.manager || "Système",
              action: e.action || "",
            });
          }
        }
        // Newest first
        entries.sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")));
        const limited = entries.slice(0, 500);
        setCache(cacheKey, limited, 5000);
        return limited;
      } catch (e) {
        console.error("getPayrollLogs error:", e);
        return [];
      }
    },
    getTopPerformers: async (_: any, { month }: { month: string }) => {
      await initializePayrollTable(month);
      const tableName = `paiecurrent_${month}`;
      try {
        const payrollRes = await pool.query(`SELECT * FROM public.\"${tableName}\"`);
        const payroll = payrollRes.rows;

        const usersRes = await pool.query('SELECT id, username, photo, \"département\" as departement FROM public.users WHERE role != \'admin\' AND is_blocked = FALSE');
        const users = usersRes.rows;

        // Only days already lived count: a day to come, even filled in advance, says nothing about performance.
        const today = formatDateLocal(getLogicalDate(new Date())) as string;
        const dayOf = (d: any) => (d instanceof Date ? formatDateLocal(d) : String(d).slice(0, 10)) as string;
        const plain = (t: any) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
        const statsMap = new Map<string, { totalMins: number, daysWorked: number, totalRetard: number, onTimeDays: number, totalInfractions: number, absences: number }>();

        payroll.forEach((row: any) => {
          const date = dayOf(row.date);
          if (date > today) return;
          const uid = String(row.user_id);
          if (!statsMap.has(uid)) statsMap.set(uid, { totalMins: 0, daysWorked: 0, totalRetard: 0, onTimeDays: 0, totalInfractions: 0, absences: 0 });
          const stats = statsMap.get(uid)!;
          const presentVal = parseFloat(row.present || 0);
          const remark = plain(row.remarque);
          // Rest, leave and sick leave are neither worked days nor absences.
          const away = remark.startsWith("repos") || remark.startsWith("conge") || remark.includes("maladie");
          const pointed = !!(row.clock_in && String(row.clock_in).trim()) || !!(row.clock_out && String(row.clock_out).trim());
          if (presentVal <= 0) {
            if (!away && date < today) stats.absences += 1;
            return;
          }
          // A worked day: the employee really came (a fingerprint, or the admin wrote « Présent » by hand).
          if (away || !(pointed || remark.startsWith("present"))) return;
          stats.daysWorked += presentVal;
          stats.totalRetard += (row.retard || 0);
          stats.totalInfractions += (row.infraction || 0);

          // Disciplined day: 0 retard AND 0 infraction -> proportional onTimeDays
          if ((row.retard || 0) === 0 && (row.infraction || 0) === 0) {
            stats.onTimeDays += presentVal;
          }

          if (row.clock_in && row.clock_out) {
            try {
              // Several fingerprints in the day: each entry → exit is counted, as everywhere else.
              const paired = row.updated ? null : pairedMinutes(row.punches);
              const [h1, m1] = row.clock_in.split(':').map(Number);
              const [h2, m2] = row.clock_out.split(':').map(Number);
              if (paired !== null) stats.totalMins += paired;
              else if (!isNaN(h1) && !isNaN(m1) && !isNaN(h2) && !isNaN(m2)) {
                let diff = (h2 * 60 + m2) - (h1 * 60 + m1);
                if (diff < 0) diff += 24 * 60; // Over midnight
                stats.totalMins += diff;
              }
            } catch (e) { }
          }
        });

        const all = users.map((user: any) => {
          const stats = statsMap.get(String(user.id)) || { totalMins: 0, daysWorked: 0, totalRetard: 0, onTimeDays: 0, totalInfractions: 0, absences: 0 };
          const totalHours = parseFloat((stats.totalMins / 60).toFixed(1));
          const avg = stats.daysWorked > 0 ? parseFloat((totalHours / stats.daysWorked).toFixed(1)) : 0;
          const rate = stats.daysWorked > 0 ? stats.onTimeDays / stats.daysWorked : 0;
          return {
            user: { ...user, departement: user.departement },
            totalHours,
            daysWorked: stats.daysWorked,
            avgHoursPerDay: avg,
            totalRetard: stats.totalRetard,
            onTimeDays: stats.onTimeDays,
            absences: stats.absences,
            infractions: stats.totalInfractions,
            punctualityScore: Math.round(rate * 1000) / 10
          };
        }).filter((r: any) => r.daysWorked > 0);

        // Someone who came two days and was on time twice is not « best of the month »:
        // only those who worked at least 60 % of the days of the most present employee are ranked.
        const most = all.reduce((m: number, r: any) => Math.max(m, r.daysWorked), 0);
        const results = all
          .filter((r: any) => r.daysWorked >= most * 0.6)
          // Best punctuality first; then fewer absences, less lateness, fewer fines; between equals, the most hours worked wins.
          .sort((a: any, b: any) =>
            b.punctualityScore - a.punctualityScore || a.absences - b.absences || a.totalRetard - b.totalRetard ||
            a.infractions - b.infractions || b.totalHours - a.totalHours || b.daysWorked - a.daysWorked)
          .slice(0, 5);

        return results;
      } catch (e) {
        console.error("getTopPerformers error:", e);
        return [];
      }
    },

    userAttendanceHistory: async (_: any, { userId, startDate, endDate }: any) => {
      const start = new Date(startDate);
      const end = new Date(endDate);

      // Check if user is in coupure mode
      const [userRes, scheduleRes] = await Promise.all([
        pool.query('SELECT is_coupure FROM public.users WHERE id = $1', [userId]),
        pool.query('SELECT is_coupure FROM public.user_schedules WHERE user_id = $1', [userId])
      ]);
      const isCoupure = userRes.rows[0]?.is_coupure || scheduleRes.rows[0]?.is_coupure;

      const dates = [];
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        dates.push(new Date(d));
      }

      const promises = dates.map(async (d) => {
        const dateStr = d.toISOString().split('T')[0];

        // Fetch punches for this logical day
        const dayPunches = await fetchDayPunches(d, userId);
        dayPunches.sort((a: any, b: any) => new Date(a.device_time).getTime() - new Date(b.device_time).getTime());

        // FILTER: Remove punches that belong to "Next Day Start" (Day X+1 >= 06:00)
        let filteredPunches = dayPunches;
        if (dayPunches.length > 0) {
          const firstP = dayPunches[0];
          const firstD = new Date(firstP.device_time);

          const isNextDay = firstD.getDate() !== d.getDate();
          if (isNextDay && firstD.getHours() >= 6) {
            filteredPunches = [];
          }
        }

        if (filteredPunches.length > 0) {
          const firstP = filteredPunches[0];
          const firstDate = new Date(firstP.device_time);
          const isNextDay = firstDate.getDate() !== d.getDate();

          let clockIn = null;
          let clockOut = null;
          let shift = "Indéfini";
          let hours = 0;

          if (isNextDay) {
            // Late Exit case (e.g. 02:00 AM on Day X+1)
            clockIn = null;
            const lastP = filteredPunches[filteredPunches.length - 1];
            clockOut = formatTime(lastP.device_time);
            shift = "Soir";
            hours = 0; // Cannot calculate duration without entry
          } else {
            // Standard Entry (Day X)
            clockIn = formatTime(firstP.device_time);
            const lastDate = filteredPunches.length > 1 ? new Date(filteredPunches[filteredPunches.length - 1].device_time) : null;

            if (filteredPunches.length > 1) {
              clockOut = formatTime(filteredPunches[filteredPunches.length - 1].device_time);

              // For coupure (split shift) mode, calculate hours as sum of sessions
              if (isCoupure && filteredPunches.length >= 4) {
                // P1: punch 0 (in) to punch 1 (out)
                // P2: punch 2 (in) to punch 3 (out)
                let totalMins = 0;

                // Session 1: P1_in to P1_out
                const p1In = new Date(filteredPunches[0].device_time);
                const p1Out = new Date(filteredPunches[1].device_time);
                totalMins += Math.floor((p1Out.getTime() - p1In.getTime()) / 60000);

                // Session 2: P2_in to P2_out
                const p2In = new Date(filteredPunches[2].device_time);
                const p2Out = new Date(filteredPunches[3].device_time);
                totalMins += Math.floor((p2Out.getTime() - p2In.getTime()) / 60000);

                hours = parseFloat((totalMins / 60).toFixed(1));
                shift = "Coupure (Split)";
              } else if (isCoupure && filteredPunches.length >= 2) {
                // Partial coupure - only first session
                const p1In = new Date(filteredPunches[0].device_time);
                const p1Out = new Date(filteredPunches[1].device_time);
                const totalMins = Math.floor((p1Out.getTime() - p1In.getTime()) / 60000);
                hours = parseFloat((totalMins / 60).toFixed(1));
                shift = "Coupure (Split)";
              } else if (lastDate) {
                // Standard calculation for non-coupure
                const durationMs = lastDate.getTime() - firstDate.getTime();
                hours = parseFloat((durationMs / (1000 * 60 * 60)).toFixed(1));
              }
            }

            if (!isCoupure) {
              const isOngoing = filteredPunches.length % 2 !== 0;
              shift = determineShift(firstDate, lastDate, isOngoing);
            }
          }

          return {
            date: dateStr,
            clockIn,
            clockOut,
            raw_punches: filteredPunches.map((p: any) => formatTime(p.device_time)),
            shift,
            hours
          };
        } else {
          return { date: dateStr, clockIn: null, clockOut: null, raw_punches: [], shift: null, hours: 0 };
        }
      });

      const results: any[] = await Promise.all(promises);
      // The computed day wins over this raw reading: it knows the night posts (19:30 → 07:30 is ONE
      // day, and the morning exit is not the next day's entry).
      const months = new Set(results.map((r) => String(r.date).slice(0, 7).replace('-', '_')));
      const stored = new Map<string, any>();
      for (const mk of months) {
        const rows = await pool.query(
          `SELECT * FROM public."paiecurrent_${mk}" WHERE user_id = $1`, [userId]).catch(() => ({ rows: [] as any[] }));
        for (const r of rows.rows) stored.set(formatDateLocal(r.date) as string, r);
      }
      const mins = (t: any) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
      for (const r of results) {
        const k = stored.get(r.date);
        // The fingerprints kept on the computed day are the ones that belong to it (a night exit goes with its night).
        const kept = k?.punches ? String(k.punches).split(',').filter(Boolean) : null;
        if (kept) r.raw_punches = kept;
        if (!k || isCoupure) continue;
        const a = mins(k.clock_in), b = mins(k.clock_out);
        // No entry on the computed day: the raw punch seen here belongs to another day (exit of the night before).
        if (a === null) { r.clockIn = null; r.clockOut = null; r.hours = 0; r.shift = null; continue; }
        r.clockIn = String(k.clock_in).slice(0, 5);
        r.clockOut = b === null ? null : String(k.clock_out).slice(0, 5);
        if (b !== null) {
          // Four fingerprints or more: the time is the sum of each entry → exit, not first → last.
          const paired = kept && !k.updated ? pairedMinutes(kept) : null;
          r.hours = parseFloat(((paired ?? ((b - a + 1440) % 1440)) / 60).toFixed(1));
          if (b < a) r.shift = "Nuit";
        }
      }
      return results;
    },
    personnelStatus: async (_: any, { filter, date }: { filter?: string, date?: string }) => {
      // Use midpoint to avoid TZ shifts
      const targetDate = date ? new Date(date + 'T12:00:00') : new Date();
      const logicalDay = getLogicalDate(targetDate);
      const dateSQL = formatDateLocal(logicalDay);
      if (!dateSQL) return [];

      // Check cache first (30 second TTL for today, 5 minutes for past dates)
      const isToday = dateSQL === formatDateLocal(getLogicalDate(new Date()));
      const cacheKey = `personnelStatus:${dateSQL}`;
      const cached = getCached(cacheKey);
      if (cached) {
        return cached;
      }
      const rules = await getPointageRules();
      const dayOfWeekIndex = logicalDay.getDay();
      const dayCols = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
      const dayCol = dayCols[dayOfWeekIndex];

      const monthKey = dateSQL.substring(0, 7).replace('-', '_');
      const payrollTableName = `paiecurrent_${monthKey}`;
      await Promise.all([
        initializePayrollTable(monthKey),
        ensureStaticIndexes(),
        ensureNotificationsTable()
      ]);

      // Parallelize Fetching with optimized index-friendly queries
      const nextDateSQL = formatDateLocal(new Date(logicalDay.getTime() + 86400000));
      const [usersRes, schedulesRes, allPunches, retardsRes, absentsRes, payrollRes, monthAbsentsRes, monthRetardsRes] = await Promise.all([
        pool.query(`
          SELECT id, username, role, status, zktime_id, "département" as departement, email, phone, cin, cnss, base_salary, photo, is_blocked, permissions, nbmonth, is_coupure, is_fixed
          FROM public.users
          ORDER BY id ASC
        `),
        pool.query('SELECT * FROM public.user_schedules'),
        fetchDayPunches(logicalDay),
        pool.query('SELECT user_id, reason, auto FROM public.retards WHERE date >= $1 AND date < $2', [dateSQL, nextDateSQL]),
        pool.query('SELECT user_id, reason, type FROM public.absents WHERE date >= $1 AND date < $2', [dateSQL, nextDateSQL]),
        pool.query(`SELECT * FROM public."${payrollTableName}" WHERE date = $1`, [dateSQL]),
        pool.query(`SELECT user_id, COUNT(*) as count FROM public.absents WHERE date >= '${dateSQL.substring(0, 7)}-01' AND date <= '${dateSQL}' AND (user_id, date) NOT IN (SELECT user_id, date FROM public.retards WHERE date >= '${dateSQL.substring(0, 7)}-01' AND date <= '${dateSQL}') GROUP BY user_id`),
        pool.query(`SELECT user_id, COUNT(*) as count FROM public.retards WHERE date >= '${dateSQL.substring(0, 7)}-01' AND date <= '${dateSQL}' GROUP BY user_id`)
      ]);

      const users = usersRes.rows.map((u: any) => ({
        ...u,
        base_salary: parseFloat(u.base_salary || 0),
        is_blocked: !!u.is_blocked,
        permissions: typeof u.permissions === 'object' ? JSON.stringify(u.permissions) : u.permissions
      }));

      const schedulesMap = new Map<number, any>();
      schedulesRes.rows.forEach((s: any) => schedulesMap.set(Number(s.user_id), s));

      const retardsMap = new Map<number, any>();
      retardsRes.rows.forEach((r: any) => retardsMap.set(Number(r.user_id), r));

      const absentsMap = new Map<number, any[]>();
      absentsRes.rows.forEach((a: any) => {
        const uid = Number(a.user_id);
        if (!absentsMap.has(uid)) absentsMap.set(uid, []);
        absentsMap.get(uid)!.push(a);
      });

      // Use dayPayrollMap as expected by downstream logic
      const dayPayrollMap = new Map<number, any>();
      payrollRes.rows.forEach((p: any) => dayPayrollMap.set(Number(p.user_id), p));

      const monthAbsentsMap = new Map<number, number>();
      monthAbsentsRes.rows.forEach((r: any) => monthAbsentsMap.set(Number(r.user_id), parseInt(r.count)));

      const monthRetardsMap = new Map<number, number>();
      monthRetardsRes.rows.forEach((r: any) => monthRetardsMap.set(Number(r.user_id), parseInt(r.count)));

      // Days excused for the whole team: approved leave, and days set by hand in the « Rapport mensuel »
      // calendar (C congé, S maladie, R repos, T travail, A absence). The daily status follows them too.
      const monthStart = `${dateSQL.substring(0, 7)}-01`;
      const handDays = new Map<number, Record<string, string>>();
      const leaveDays = new Map<number, Set<string>>();
      try {
        if ((await pool.query(`SELECT to_regclass('public.pay_forecast_adjust') AS t`)).rows[0]?.t) {
          const h = await pool.query(`SELECT user_id, days FROM public.pay_forecast_adjust WHERE month = $1 AND days IS NOT NULL AND days <> '{}'::jsonb`, [dateSQL.substring(0, 7)]);
          h.rows.forEach((r: any) => handDays.set(Number(r.user_id), r.days || {}));
        }
        if ((await pool.query(`SELECT to_regclass('public.leave_requests') AS t`)).rows[0]?.t) {
          const l = await pool.query(
            `SELECT user_id, to_char(g::date, 'YYYY-MM-DD') AS d FROM public.leave_requests l,
                    generate_series(GREATEST(start_date::date, $1::date), LEAST(end_date::date, $2::date), interval '1 day') g
              WHERE status = 'Approuvé' AND start_date::date <= $2::date AND end_date::date >= $1::date
                AND (jsonb_typeof(to_jsonb(l)->'leave_dates') IS DISTINCT FROM 'array' OR jsonb_array_length(to_jsonb(l)->'leave_dates') = 0
                     OR to_jsonb(l)->'leave_dates' ? to_char(g::date, 'YYYY-MM-DD'))`, [monthStart, dateSQL]);
          l.rows.forEach((r: any) => { const u = Number(r.user_id); if (!leaveDays.has(u)) leaveDays.set(u, new Set()); leaveDays.get(u)!.add(r.d); });
        }
        // An absence recorded on such a day is not an absence: take it out of the month's count.
        const excused = new Set<number>([...handDays.keys(), ...leaveDays.keys()]);
        if (excused.size) {
          const ab = await pool.query(
            `SELECT user_id, to_char(date, 'YYYY-MM-DD') AS d FROM public.absents WHERE user_id = ANY($1::int[]) AND date >= $2 AND date < ($3::date + 1)`,
            [[...excused], monthStart, dateSQL]);
          ab.rows.forEach((r: any) => {
            const u = Number(r.user_id), code = handDays.get(u)?.[r.d];
            if ((code && code !== 'A') || (!code && leaveDays.get(u)?.has(r.d))) {
              const n = monthAbsentsMap.get(u) || 0;
              if (n > 0) monthAbsentsMap.set(u, n - 1);
            }
          });
        }
      } catch (e) { console.error('[personnelStatus] excused days', e); }

      const punchesByUser = new Map<number, any[]>();
      allPunches.forEach((p: any) => {
        const uid = Number(p.user_id);
        if (!punchesByUser.has(uid)) punchesByUser.set(uid, []);
        punchesByUser.get(uid)!.push(p);
      });

      // Employees whose hours come from the planning, day by day (the same rule as the calculation of the day).
      const toMinutes = (t: any) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
      const hasDayHours = (u: any, sch: any) => ((!!sch?.is_fixed) || (!!u.is_fixed) || hasOwnHours(sch)) && !((!!sch?.is_coupure) || (!!u.is_coupure)) && !(rules.chef.on && u.departement === 'Chef_Cuisine');
      const nightOn = (sch: any, col: string) => {
        const name = String(sch?.[col] || '').trim().toLowerCase();
        if (!rules.night.on || !name || name === 'repos') return null;
        const a = toMinutes(sch?.[`${col}_in`] || sch?.fixed_in), b = toMinutes(sch?.[`${col}_out`] || sch?.fixed_out);
        return a !== null && b !== null && a >= 12 * 60 && b <= a ? { in: a, out: b } : null;
      };
      const nightMargin = Math.round(rules.night.marginHours * 60);
      const dayStartMs = new Date(`${dateSQL}T00:00:00.000+01:00`).getTime();
      const prevCol = dayCols[(dayOfWeekIndex + 6) % 7];
      const nextDayPunches = new Map<number, any[]>();
      if (users.some((u: any) => hasDayHours(u, schedulesMap.get(Number(u.id))) && nightOn(schedulesMap.get(Number(u.id)), dayCol))) {
        (await fetchDayPunches(new Date(logicalDay.getTime() + 86400000))).forEach((p: any) => {
          const uid = Number(p.user_id);
          if (!nextDayPunches.has(uid)) nextDayPunches.set(uid, []);
          nextDayPunches.get(uid)!.push(p);
        });
      }

      const results = users.map((user: any) => {
        const uId = Number(user.id);
        const schedule = schedulesMap.get(uId);
        const plannedShift = schedule ? schedule[dayCol] : "Repos";
        // A day left blank in the planning is a day without work.
        const originalShiftType = plannedShift && String(plannedShift).trim() ? plannedShift : "Repos";
        const dayHours = hasDayHours(user, schedule);
        const fixedStart: string | null = dayHours ? (schedule?.[`${dayCol}_in`] || schedule?.fixed_in || "08:00") : null;
        const fixedEnd: string | null = dayHours ? (schedule?.[`${dayCol}_out`] || schedule?.fixed_out || "17:00") : null;
        let shiftType = originalShiftType;

        let userPunches = punchesByUser.get(Number(user.id)) || [];
        // Night post: the exit of the next morning belongs to the night; this morning's first punches may close last night.
        const nightNow = dayHours ? nightOn(schedule, dayCol) : null;
        const nightBefore = dayHours && !nightNow ? nightOn(schedule, prevCol) : null;
        const punchAt = (p: any) => parseMachineDate(p.device_time).getTime();
        if (nightNow) {
          const from = dayStartMs + nightEntryFrom(nightNow.in, nightMargin) * 60000, to = dayStartMs + nightExitEnd(nightNow.out, nightMargin, schedule, dayCols[(dayOfWeekIndex + 1) % 7]) * 60000;
          userPunches = [...userPunches, ...(nextDayPunches.get(uId) || [])].filter((p: any) => punchAt(p) >= from && punchAt(p) <= to);
        } else if (nightBefore) {
          let cut = dayStartMs + (nightExitEnd(nightBefore.out, nightMargin, schedule, dayCol) - 1440) * 60000;
          const startsAt = originalShiftType !== "Repos" ? toMinutes(fixedStart) : null;
          if (startsAt !== null) cut = Math.min(cut, dayStartMs + (startsAt - 60) * 60000);
          userPunches = userPunches.filter((p: any) => punchAt(p) > cut);
        }
        userPunches.sort((a: any, b: any) => new Date(a.device_time).getTime() - new Date(b.device_time).getTime());

        let clockIn = null;
        let clockOut = null;
        let shift = (shiftType === "Repos") ? null : shiftType;

        if (userPunches.length > 0) {
          // Override Repos for calculation
          if (shiftType === "Repos") shiftType = "Matin";
          const firstDate = parseMachineDate(userPunches[0].device_time);
          clockIn = formatTime(userPunches[0].device_time);

          if (userPunches.length > 1) {
            clockOut = formatTime(userPunches[userPunches.length - 1].clock_out || userPunches[userPunches.length - 1].device_time);
          }
          const lastDate = userPunches.length > 1 ? parseMachineDate(userPunches[userPunches.length - 1].device_time) : null;
          const isOngoing = userPunches.length % 2 !== 0;
          shift = determineShift(firstDate, lastDate, isOngoing);

          // Update shiftType but prioritize the PLANNED shift if available.
          // This ensures that if they are planned "Soir" but arrive early (11am), we still use 16:00 as start time (so no retard).
          if (shift && shift !== "Non défini") {
            const detectedShift = shift;
            const hasPlannedShift = originalShiftType && originalShiftType !== "Repos";

            if (!hasPlannedShift) {
              shiftType = detectedShift;
            } else {
              // Base Priority: Schedule first
              shift = originalShiftType;
              shiftType = originalShiftType;

              // EXCEPTION: If scheduled "Soir" but detected "Doublage" with a true Morning start
              // (e.g. Ghassen starts 07:49 -> Doublage, Nejah starts 11:18 -> Soir)
              if (originalShiftType === "Soir" && detectedShift === "Doublage") {
                const startH = getTunisiaHour(firstDate);
                // Threshold: 11:00 AM. If started before this, it's a true Doublage/Morning start
                if (startH < 11) {
                  shift = "Doublage";
                  shiftType = "Doublage"; // Also update logic to check retard against 07:00, not 16:00
                }
              }
            }
          }
        }

        // Determine State for Dashboard
        let state = 'Absent';
        const hasPunches = userPunches.length > 0;

        // Check manual overrides in Absents table
        const userAbsents = absentsMap.get(uId) || [];
        const currentRetardRecord = retardsMap.get(uId);

        // Live Retard Detection
        const sTypeUpper = (shiftType || "").toUpperCase();
        let liveDelay = null;
        let isLiveRetard = false;
        // No work planned that day: whoever comes anyway is present, never late.
        const unplannedDay = originalShiftType === "Repos";
        if (hasPunches && sTypeUpper !== "REPOS" && !unplannedDay) {
          let startHour = (sTypeUpper === "SOIR") ? 16 : 7;

          // Planned hours of the day when there are some; the old 07:00 / 16:00 shifts otherwise.
          const shiftStartTime = fixedStart
            ? new Date(`${dateSQL}T${fixedStart}:00.000+01:00`)
            : new Date(`${dateSQL}T${String(startHour).padStart(2, "0")}:00:00.000+01:00`);
          const firstD = parseMachineDate(userPunches[0].device_time);
          const loneExit = !!nightNow && userPunches.length === 1 && nightLoneExit(firstD.getTime(), dayStartMs, nightNow);
          if (firstD > shiftStartTime && !loneExit) {
            const diffMins = Math.floor((firstD.getTime() - shiftStartTime.getTime()) / 60000);
            if (diffMins > 0 && !(rules.tolerance.on && diffMins <= rules.tolerance.minutes)) {
              isLiveRetard = true;
              liveDelay = formatDuration(diffMins);
            }
          }
        }

        // CORRECTION: Even if DB has a retard (from faulty earlier logic), re-verify if it is VALID under new rules
        // If we have punches, and the shift is Soir (16:00), and entry is 11:18, it shouldn't be retard.
        let validRetard = isLiveRetard;

        // If DB says retard but live calculation (with corrected shiftType) says NO retard, we trust the corrected logic
        // EXCEPT if the DB retard is a manual override (which we can't easily distinguish from auto, but usually auto matches format)
        // With planned hours, an automatic line of the register never beats what the punches say now.
        const dbRetard = (fixedStart || unplannedDay) && currentRetardRecord?.auto ? null : currentRetardRecord;
        if (dbRetard) {
          // Re-check detection with the SAFE shiftType
          if (hasPunches && sTypeUpper === "SOIR" && clockIn && !fixedStart) {
            // If shift is Soir, and we have punches, verify start time
            const startHour = 16;
            const shiftStartTime = new Date(`${dateSQL}T${String(startHour).padStart(2, "0")}:00:00.000+01:00`);
            const firstD = parseMachineDate(userPunches[0].device_time);

            if (firstD <= shiftStartTime) {
              // He arrived BEFORE start time. This DB retard is INVALID (legacy from bug).
              validRetard = false;
            } else {
              validRetard = true;
            }
          } else {
            // Trust DB for other cases (or if it's manual)
            validRetard = true;
          }
        }

        const isRetard = validRetard;
        // If we invalidated the retard, clear the delay string
        let delay = isRetard ? (dbRetard?.reason || liveDelay) : null;
        let currentInfraction = 0;

        // Calculate live infraction if it's a retard
        if (isRetard && delay) {
          let mins = 0;
          if (delay.includes("h")) {
            const hMatch = delay.match(/(\d+)h/);
            const minMatch = delay.match(/(\d+)m/);
            const h = hMatch ? parseInt(hMatch[1]) : 0;
            const ms = minMatch ? parseInt(minMatch[1]) : 0;
            mins = h * 60 + ms;
          } else {
            const m = delay.match(/(\d+)/);
            if (m) mins = parseInt(m[1]);
          }
          if (rules.fine.on && mins > rules.fine.afterMinutes) currentInfraction = rules.fine.amount;
        }

        const isManualPresent = userAbsents.some((a: any) => {
          const t = (a.type || "").toLowerCase().trim();
          return t === "présent" || t === "present" || t === "justifié" || t === "justifie";
        });
        const isManualAbsent = userAbsents.length > 0 && !isManualPresent;


        // Check if we're querying for today and if it's too early to mark as absent
        const todayNow = new Date();
        const currentLogicalDate = getLogicalDate(todayNow);
        const isToday = formatDateLocal(logicalDay) === formatDateLocal(currentLogicalDate);

        // TZ: Use Tunisia hour/min instead of server-local (Vercel=UTC vs Local=Tunis)
        const currentHourReal = getTunisiaHour(todayNow);
        const currentMin = getTunisiaMinute(todayNow);

        // Adjust hour for logical day tail (00:00 - 04:00)
        const adjustedHour = (currentHourReal < 4) ? currentHourReal + 24 : currentHourReal;
        const currentTotalMins = adjustedHour * 60 + currentMin;

        // Intelligent Absence detection: if it's past shift start + grace period, show as Absent
        let isOverdue = false;
        const fixedStartMin = toMinutes(fixedStart);
        if (fixedStartMin !== null) {
          // Planned hours: absent only after the delay set in the rules (never, when the rule is off).
          if (rules.autoAbsence.on && currentTotalMins > fixedStartMin + rules.autoAbsence.afterMinutes) isOverdue = true;
        } else if (sTypeUpper === "MATIN" || sTypeUpper === "DOUBLAGE") {
          // Matin starts at 07:00. Overdue by 07:15 (15 min grace)
          if (currentTotalMins > (7 * 60 + 15)) isOverdue = true;
        } else if (sTypeUpper === "SOIR") {
          // Soir starts at 16:00. Overdue by 16:15
          if (currentTotalMins > (16 * 60 + 15)) isOverdue = true;
        }

        const shiftEndLimit = (sTypeUpper === "SOIR") ? 23 : 16;
        const isTooEarlyToMarkAbsent = isToday && !isOverdue && (fixedStartMin !== null || adjustedHour < shiftEndLimit);

        // PRIORITY: Actual fingerprint punches override everything
        if (hasPunches) {
          // Check for Missing Exit on past days
          const isPastDayStatus = logicalDay.getTime() < currentLogicalDate.getTime();

          // Only mark as Missing_Exit if:
          // 1. It's a past day
          // 2. They have a clock IN (started work)
          // 3. They don't have a clock OUT (didn't finish)
          if (isPastDayStatus && clockIn && !clockOut) {
            state = 'Missing_Exit';
          } else {
            state = isRetard ? 'Retard' : 'Présent';
          }
        } else if (isManualPresent) {
          state = isRetard ? 'Retard' : 'Présent';
        } else if (isManualAbsent) {
          state = 'Absent';
        } else if (shiftType === "Repos") {
          state = 'Repos';
        } else if (isTooEarlyToMarkAbsent || logicalDay.getTime() > currentLogicalDate.getTime()) {
          // Future work day or too early for today
          state = 'Non Connecté';
        } else {
          state = 'Absent';
        }

        // Split Shift detection for Chef_Cuisine display
        if (user.departement === 'Chef_Cuisine' && userPunches.length > 0) {
          const hasMatin = userPunches.some((p: any) => getTunisiaHour(new Date(p.device_time)) < 16);
          const hasSoir = userPunches.some((p: any) => getTunisiaHour(new Date(p.device_time)) >= 16);
          if (hasMatin && hasSoir) shift = "Coupure (Split)";
          else if (hasMatin) shift = "Coupure (Matin)";
          else if (hasSoir) shift = "Coupure (Soir)";
        }

        // PRIORITY: If manually updated in payroll, use those values
        const userPayroll = dayPayrollMap.get(uId);
        const isManuallyUpdated = userPayroll && userPayroll.updated === true;

        if (isManuallyUpdated) {
          clockIn = userPayroll.clock_in || clockIn;
          clockOut = userPayroll.clock_out || clockOut;

          if (userPayroll.present === 1) {
            // Check if it was explicitly marked as retard in payroll table
            // In paiecurrent, retard is an Int (minutes)
            state = (userPayroll.retard > 0) ? 'Retard' : 'Présent';
          } else {
            state = 'Absent';
          }
        }

        // An approved leave is written on the payroll line as present = 1 (paid) with the leave type as remark.
        // Paid or not, the employee is NOT at work that day: show « Congé », unless he clocked in after all.
        const leaveNote = String(userPayroll?.remarque || '').trim();
        const clockedToday = userPunches.length > 0 || hasTime(userPayroll?.clock_in);
        if (!clockedToday && (/^cong[ée]/i.test(leaveNote) || leaveDays.get(uId)?.has(dateSQL))) {
          state = 'Congé';
        }
        // A line written « Repos » (by the calculation or by hand) is a rest day, not an absence.
        else if (!clockedToday && /^repos$/i.test(leaveNote)) {
          state = 'Repos';
        }
        // A day corrected by hand in the « Rapport mensuel » calendar wins over the automatic status.
        const handCode = handDays.get(uId)?.[dateSQL];
        if (handCode && !clockedToday) {
          if (handCode === 'C' || handCode === 'S') state = 'Congé';
          else if (handCode === 'R') state = 'Repos';
          else if (handCode === 'T') state = 'Présent';
          else if (handCode === 'A' || handCode === 'M') state = 'Absent';
        }

        let workedHours = null;
        const isCoupure = user.is_coupure || schedule?.is_coupure;

        // Use payroll data if available for accurate coupure segment calculation
        let p1_in = userPayroll?.p1_in || null;
        let p1_out = userPayroll?.p1_out || null;
        let p2_in = userPayroll?.p2_in || null;
        let p2_out = userPayroll?.p2_out || null;

        // If not in payroll yet, try to derive from live punches if it looks like coupure
        // Use sequential pairing: punch 1 = P1_in, punch 2 = P1_out, punch 3 = P2_in, punch 4 = P2_out
        if (!p1_in && isCoupure && userPunches.length >= 1) {
          p1_in = formatTime(userPunches[0].device_time);
          if (userPunches.length >= 2) {
            p1_out = formatTime(userPunches[1].device_time);
          }
          if (userPunches.length >= 3) {
            p2_in = formatTime(userPunches[2].device_time);
          }
          if (userPunches.length >= 4) {
            p2_out = formatTime(userPunches[3].device_time);
          }
        }

        if (isCoupure && (p1_in && p1_out || p2_in && p2_out)) {
          let totalMins = 0;
          if (p1_in && p1_out) {
            const [h1, m1] = p1_in.split(':').map(Number);
            const [h2, m2] = p1_out.split(':').map(Number);
            let diff = (h2 * 60 + m2) - (h1 * 60 + m1);
            if (diff < 0) diff += 24 * 60;
            totalMins += diff;
          }
          if (p2_in && p2_out) {
            const [h1, m1] = p2_in.split(':').map(Number);
            const [h2, m2] = p2_out.split(':').map(Number);
            let diff = (h2 * 60 + m2) - (h1 * 60 + m1);
            if (diff < 0) diff += 24 * 60;
            totalMins += diff;
          }
          if (totalMins > 0) {
            workedHours = `${Math.floor(totalMins / 60)}h ${totalMins % 60}m`;
          }
        }

        const punchTimes = userPunches.map((p: any) => formatTime(p.device_time)).filter(Boolean) as string[];
        if (!workedHours && !isCoupure && !isManuallyUpdated) {
          const paired = pairedMinutes(punchTimes);
          if (paired !== null) workedHours = fmtMins(paired);
        }
        if (!workedHours) {
          if (clockIn && clockOut) {
            try {
              const [h1, m1] = clockIn.split(':').map(Number);
              const [h2, m2] = clockOut.split(':').map(Number);
              let diffMins = (h2 * 60 + m2) - (h1 * 60 + m1);
              if (diffMins < 0) diffMins += 24 * 60; // Handle overnight
              const hours = Math.floor(diffMins / 60);
              const mins = diffMins % 60;
              workedHours = `${hours}h ${mins}m`;
            } catch (e) { }
          } else if (userPunches.length >= 2) {
            const start = new Date(userPunches[0].device_time).getTime();
            const end = new Date(userPunches[userPunches.length - 1].device_time).getTime();
            const diffMs = end - start;
            const hours = Math.floor(diffMs / (1000 * 60 * 60));
            const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
            workedHours = `${hours}h ${mins}m`;
          }
        }

        // Au travail maintenant ? Les empreintes alternent entrée / sortie. Une même personne
        // qui pose le doigt plusieurs fois de suite (moins de 3 min d'écart) ne compte qu'une fois.
        let passages = 0, lastKept = -Infinity
        for (const p of userPunches) {
          const t = parseMachineDate(p.device_time).getTime()
          if (t - lastKept >= 3 * 60000) { passages++; lastKept = t }
        }
        const atWork = isToday && passages % 2 === 1

        return {
          user,
          attendance: userPunches[0] || null,
          atWork,
          punches: punchTimes,
          clockIn,
          clockOut,
          state,
          shift,
          workedHours,
          delay,
          infraction: isManuallyUpdated ? parseFloat(userPayroll.infraction || 0) : Math.max(currentInfraction, (userPayroll ? parseFloat(userPayroll.infraction || 0) : 0)),
          remarque: userPayroll ? userPayroll.remarque : (isRetard ? delay : null),
          lastPunch: userPunches.length > 0 ? userPunches[userPunches.length - 1].device_time : null,
          is_blocked: !!user.is_blocked,
          schedule,
          p1_in, p1_out, p2_in, p2_out,
          absentDaysCount: monthAbsentsMap.get(uId) || 0,
          daysLateCount: monthRetardsMap.get(uId) || 0
        };
      });

      // Sorting: "always the last finger point is the first"
      results.sort((a: any, b: any) => {
        const timeA = a.lastPunch ? new Date(a.lastPunch).getTime() : 0;
        const timeB = b.lastPunch ? new Date(b.lastPunch).getTime() : 0;
        return timeB - timeA;
      });

      // Cache results (30s for today, 5 min for past dates)
      const cacheTTL = isToday ? 30000 : 300000;
      setCache(cacheKey, results, cacheTTL);

      return results;
    },
  },
  Mutation: {
    installModuleFile: async (_: any, { content }: { content: string }, context: any) => {
      const result = await installModuleFile(content, context?.userDone || null);
      if (result.success) {
        invalidateCache();
        await createNotification('system', "Module installé", result.message, null, context?.userDone, '/modules');
      }
      return result;
    },
    removeModuleLicense: async (_: any, { licenseId }: { licenseId: string }) => {
      const ok = await removeLicense(licenseId);
      invalidateCache();
      return ok;
    },
    addUser: async (_: any, { input }: { input: any }, context: any) => {
      try {
        await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS photo TEXT');
        await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN DEFAULT false');
        await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS nbmonth INT');
        await pool.query('ALTER TABLE public.users ALTER COLUMN nbmonth DROP NOT NULL');
        await pool.query('ALTER TABLE public.users ALTER COLUMN zktime_id DROP NOT NULL');
        await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_coupure BOOLEAN DEFAULT false');
        await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS cnss VARCHAR(20)');
      } catch (e) { }

      const { username, email, phone, cin, cnss, departement, role, zktime_id, status, base_salary, photo, is_blocked, nbmonth, is_coupure, is_fixed } = input;
      const res = await pool.query(
        `INSERT INTO public.users(username, email, phone, cin, cnss, "département", role, zktime_id, status, base_salary, photo, is_blocked, nbmonth, is_coupure, is_fixed)
         VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         RETURNING id, username, email, phone, cin, cnss, "département" as departement, role, zktime_id, status, base_salary, photo, is_blocked, nbmonth, is_coupure, is_fixed`,
        [username, email, phone, cin, cnss || null, departement, role, zktime_id || null, status, base_salary, photo, is_blocked || false, nbmonth || null, is_coupure || false, is_fixed || false]
      );
      const newUser = res.rows[0];

      // Auto-sync for new user month
      await syncUserMonthAutomatically(newUser.id);

      await createNotification('system', "Action Administrative: Nouvel Employé", `L'employé ${newUser.username} a été ajouté au système.`, newUser.id, context.userDone, `/employees?userId=${newUser.id}`);
      return { ...newUser, is_blocked: !!newUser.is_blocked };
    },
    updateUser: async (_: any, { id, input }: { id: string, input: any }, context: any) => {
      try {
        await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS photo TEXT');
        await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN DEFAULT false');
        await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS nbmonth INT');
        await pool.query('ALTER TABLE public.users ALTER COLUMN nbmonth DROP NOT NULL');
        await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_coupure BOOLEAN DEFAULT false');
        await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS cnss VARCHAR(20)');
      } catch (e) { }

      const oldUserRes = await pool.query('SELECT * FROM public.users WHERE id = $1', [id]);
      const oldUser = oldUserRes.rows[0];
      if (!oldUser) throw new Error("Employé introuvable.");

      // Money stays with the administrator: from any other account the salary and its divisor are kept as they are.
      if (context?.staff?.role !== "admin") {
        input = { ...input, base_salary: oldUser.base_salary, nbmonth: oldUser.nbmonth };
      }
      const { username, email, phone, cin, cnss, departement, role, zktime_id, status, base_salary, photo, is_blocked, nbmonth, is_coupure, is_fixed } = input;
      const res = await pool.query(
        `UPDATE public.users
          SET username = $2, email = $3, phone = $4, cin = $5, cnss = $6, "département" = $7, role = $8, zktime_id = $9, status = $10, base_salary = $11, photo = $12, is_blocked = $13, nbmonth = $14, is_coupure = COALESCE($15, is_coupure), is_fixed = COALESCE($16, is_fixed)
          WHERE id = $1
          RETURNING id, username, email, phone, cin, cnss, "département" as departement, role, zktime_id, status, base_salary, photo, is_blocked, nbmonth, is_coupure, is_fixed`,
        [id, username, email, phone, cin, cnss || null, departement, role, zktime_id || null, status, base_salary, photo, is_blocked || false, nbmonth || null, is_coupure ?? null, is_fixed ?? null]
      );
      const updatedUser = res.rows[0];

      // Detect specific changes for better notification
      const changes = [];
      if (oldUser.username !== updatedUser.username) changes.push(`Nom (${oldUser.username} → ${updatedUser.username})`);
      if (oldUser["département"] !== updatedUser.departement) changes.push(`Département (${oldUser["département"]} → ${updatedUser.departement})`);
      if (oldUser.role !== updatedUser.role) changes.push(`Rôle (${oldUser.role} → ${updatedUser.role})`);
      if (oldUser.phone !== updatedUser.phone) changes.push(`Téléphone`);
      if (oldUser.email !== updatedUser.email) changes.push(`Email`);
      if (parseFloat(oldUser.base_salary || 0) !== parseFloat(updatedUser.base_salary || 0)) changes.push(`Salaire`);
      if (oldUser.is_blocked !== updatedUser.is_blocked) changes.push(updatedUser.is_blocked ? "Bloqué" : "Débloqué");

      // The month is recalculated only when something that changes the pointage was edited
      // (pointeuse number or mode), not for a phone number or a photo.
      if (String(oldUser.zktime_id ?? '') !== String(updatedUser.zktime_id ?? '') || !!oldUser.is_coupure !== !!updatedUser.is_coupure || !!oldUser.is_fixed !== !!updatedUser.is_fixed) {
        await syncUserMonthAutomatically(id);
      }

      if (changes.length > 0) {
        await createNotification('system', "Action Administrative: Profil Mis à Jour", `Le profil de ${updatedUser.username} a été mis à jour: ${changes.join(', ')}.`, updatedUser.id, context.userDone, `/employees?userId=${updatedUser.id}`);
      }
      invalidateCache();
      return { ...updatedUser, is_blocked: !!updatedUser.is_blocked };
    },
    setDepartment: async (_: any, { userIds, departement }: { userIds: string[], departement: string }, context: any) => {
      // Moves several employees into one team at once (page Employés, multiple selection).
      const ids = Array.from(new Set((userIds || []).map((x) => Number(x)))).filter((n) => Number.isInteger(n) && n > 0);
      if (!ids.length || ids.length > 1000) throw refuse("Sélection invalide.", "BAD_USER_INPUT");
      let team = String(departement || "").replace(/\s+/g, " ").trim();
      if (team === "Non assigné") team = "";
      if (team.length > 60) throw refuse("Nom d'équipe trop long (60 caractères au plus).", "BAD_USER_INPUT");
      const res = await pool.query(
        `UPDATE public.users SET "département" = $2 WHERE id = ANY($1::int[]) AND COALESCE("département", '') <> $2 RETURNING username`, [ids, team]);
      if (res.rows.length) {
        const names = res.rows.map((r: any) => r.username);
        const list = names.length > 6 ? `${names.slice(0, 6).join(", ")} et ${names.length - 6} autres` : names.join(", ");
        await createNotification('system', "Action Administrative: Équipe modifiée", `${names.length} employé(s) déplacé(s) vers « ${team || "Non assigné"} » : ${list}.`, null, context.userDone, '/employees');
        invalidateCache();
      }
      return res.rows.length;
    },
    toggleUserBlock: async (_: any, { userId, isBlocked }: { userId: string, isBlocked: boolean }, context: any) => {
      const res = await pool.query(
        `UPDATE public.users SET is_blocked = $2 WHERE id = $1 RETURNING *`,
        [userId, isBlocked]
      );
      if (res.rows.length === 0) throw new Error("User not found");
      const user = res.rows[0];
      await createNotification('system', isBlocked ? "Employé Bloqué" : "Employé Débloqué", `L'employé ${user.username} a été ${isBlocked ? 'bloqué' : 'débloqué'}.`, user.id, context.userDone);
      invalidateCache();
      return { ...user, is_blocked: !!user.is_blocked };
    },
    updateUserPermissions: async (_: any, { userId, permissions }: { userId: string, permissions: string }, context: any) => {
      try {
        await pool.query('ALTER TABLE public.logins ADD COLUMN IF NOT EXISTS permissions JSONB');
        await pool.query('ALTER TABLE public.users ADD COLUMN IF NOT EXISTS permissions JSONB');
      } catch (e) { }

      let dbId = userId;
      let isLoginId = userId.startsWith('login-');
      let isUserId = userId.startsWith('user-');

      if (isLoginId) dbId = userId.replace('login-', '');
      if (isUserId) dbId = userId.replace('user-', '');

      let row;
      if (isLoginId) {
        const res = await pool.query(`UPDATE public.logins SET permissions = $2 WHERE id = $1 RETURNING *`, [dbId, permissions]);
        if (res.rows.length === 0) throw new Error("Login account not found");
        row = res.rows[0];
        // Sync to users
        try { await pool.query('UPDATE public.users SET permissions = $2 WHERE username = $1', [row.username, permissions]); } catch (e) { }
      } else {
        // Assume user ID or 'user-' prefix
        const res = await pool.query(`UPDATE public.users SET permissions = $2 WHERE id = $1 RETURNING *`, [dbId, permissions]);
        if (res.rows.length === 0) throw new Error("User not found");
        row = res.rows[0];
        // Sync to logins
        try { await pool.query('UPDATE public.logins SET permissions = $2 WHERE username = $1', [row.username, permissions]); } catch (e) { }
      }

      await createNotification('system', "Permissions modifiées", `Les permissions de ${row.username} ont été mises à jour.`, dbId, context.userDone);

      return {
        ...row,
        permissions: typeof row.permissions === 'object' ? JSON.stringify(row.permissions) : row.permissions
      };
    },
    createLoginAccount: async (_: any, { username, password, role, permissions }: any, context: any) => {
      requireGoodPassword(password);
      const res = await pool.query(
        `INSERT INTO public.logins(username, password, role, permissions) VALUES($1, $2, $3, $4) RETURNING *`,
        [username, hashPassword(password), role, permissions || null]
      );
      const row = res.rows[0];
      await createNotification('system', "Action Administrative: Accès Créé", `Un compte d'accès a été créé pour ${row.username} avec le rôle ${row.role}.`, null, context.userDone);
      return {
        ...row,
        permissions: typeof row.permissions === 'object' ? JSON.stringify(row.permissions) : row.permissions
      };
    },
    updateLoginAccount: async (_: any, { id, username, password, role, permissions }: any, context: any) => {
      const dbId = id.replace('login-', '').replace('user-', '');
      let loginId = dbId;
      let targetUsername = username;
      let targetRole = role;

      if (id.startsWith('user-')) {
        // It's a user ID without a login record yet.
        const userId = dbId;
        // Get username and role from users table
        const uRes = await pool.query('SELECT username, role FROM public.users WHERE id = $1', [userId]);
        if (uRes.rows.length === 0) throw new Error("User not found in personnel list");
        targetUsername = uRes.rows[0].username;
        targetRole = role || uRes.rows[0].role || 'manager'; // Use provided role, or user's role, or default to 'manager'

        // Check if a login record actually exists now (maybe created meanwhile)
        const lCheck = await pool.query('SELECT id FROM public.logins WHERE username = $1', [targetUsername]);
        if (lCheck.rows.length > 0) {
          loginId = lCheck.rows[0].id; // Use the existing login ID for update
        } else {
          // If it doesn't exist, we must INSERT it.
          // Password is needed to create the login row. If the admin only wants to
          // change the access (no password entered), default it to the username so
          // the account can still log in and update it later.
          // A new access always needs a real password (it used to default to the username).
          if (!password) throw new Error("Saisissez un mot de passe pour créer cet accès.");
          requireGoodPassword(password);
          const insRes = await pool.query(
            `INSERT INTO public.logins(username, password, role, permissions) VALUES($1, $2, $3, $4) RETURNING *`,
            [targetUsername, hashPassword(password), targetRole, permissions || null]
          );
          return {
            ...insRes.rows[0],
            permissions: typeof insRes.rows[0].permissions === 'object' ? JSON.stringify(insRes.rows[0].permissions) : insRes.rows[0].permissions
          };
        }
      }

      // Standard Update
      const updates = [];
      const params = [loginId];
      let i = 2;
      if (username) { updates.push(`username = $${i++}`); params.push(username); }
      if (password) { requireGoodPassword(password); updates.push(`password = $${i++}`); params.push(hashPassword(password)); }
      if (role) { updates.push(`role = $${i++}`); params.push(role); }
      if (permissions) { updates.push(`permissions = $${i++}`); params.push(permissions); }

      if (updates.length === 0) throw new Error("No fields to update");

      // The identifier can be changed: it must stay unique, and the old one stops working at once.
      const before = (await pool.query(`SELECT username FROM public.logins WHERE id = $1`, [loginId])).rows[0];
      const renamed = !!username && !!before && String(username) !== String(before.username);
      if (renamed) {
        if (!/^[^\s]{3,60}$/.test(String(username))) throw new Error("Identifiant : 3 à 60 caractères, sans espace.");
        const taken = await pool.query(`SELECT 1 FROM public.logins WHERE LOWER(username) = LOWER($1) AND id <> $2`, [username, loginId]);
        if (taken.rows.length) throw new Error("Cet identifiant est déjà utilisé par un autre compte.");
      }

      const res = await pool.query(
        `UPDATE public.logins SET ${updates.join(', ')} WHERE id = $1 RETURNING *`,
        params
      );
      if (res.rows.length === 0) throw new Error("Compte introuvable dans la table logins.");
      const row = res.rows[0];
      if (renamed) await closeSessionsOf(before.username).catch(() => { });
      // A new password, name or role signs that account out everywhere.
      if (password || username || role) await closeSessionsOf(row.username).catch(() => { });
      await createNotification('system', "Action Administrative: Accès Modifié", `Le compte d'accès de ${row.username} a été mis à jour par un administrateur.`, null, context.userDone);

      // Sync permissions to users table if updated
      if (permissions) {
        try { await pool.query('UPDATE public.users SET permissions = $2 WHERE username = $1', [row.username, permissions]); } catch (e) { }
      }

      return {
        ...row,
        permissions: typeof row.permissions === 'object' ? JSON.stringify(row.permissions) : row.permissions
      };
    },
    deleteLoginAccount: async (_: any, { id }: { id: string }, context: any) => {
      const dbId = id.replace('login-', '').replace('user-', '');
      const check = await pool.query('SELECT username FROM public.logins WHERE id = $1', [dbId]);
      const username = check.rows[0]?.username || "Inconnu";
      await pool.query('DELETE FROM public.logins WHERE id = $1', [dbId]);
      if (check.rows[0]?.username) await closeSessionsOf(check.rows[0].username).catch(() => { });
      await createNotification('system', "Action Administrative: Accès Supprimé", `L'accès système pour ${username} a été supprimé.`, null, context.userDone);
      return true;
    },
    blockLoginAccount: async (_: any, { id, blocked }: { id: string, blocked: boolean }, context: any) => {
      const dbId = id.replace('login-', '').replace('user-', '');

      // Update full_name to 'block' if blocked, or clear it if unblocking
      const newFullName = blocked ? 'block' : null;
      await pool.query('UPDATE public.logins SET full_name = $1 WHERE id = $2', [newFullName, dbId]);

      const res = await pool.query('SELECT * FROM public.logins WHERE id = $1', [dbId]);
      if (res.rows.length === 0) {
        throw new Error("Compte introuvable");
      }

      const user = res.rows[0];
      if (blocked) await closeSessionsOf(user.username).catch(() => { });
      const actionText = blocked ? "bloqué" : "débloqué";
      await createNotification('system', "Action Administrative: Compte " + actionText, `Le compte ${user.username} a été ${actionText}.`, null, context.userDone);

      return {
        id: `login-${user.id}`,
        username: user.username,
        role: user.role,
        permissions: typeof user.permissions === 'object' ? JSON.stringify(user.permissions) : user.permissions,
        full_name: user.full_name
      };
    },
    changePassword: async (_: any, { oldPassword, newPassword }: any, context: any) => {
      // Always the signed-in account's own password, whatever id the page sends.
      if (!context.staff) throw new Error("Session expirée. Reconnectez-vous.");
      const res = await pool.query('SELECT id, password FROM public.logins WHERE id = $1', [context.staff.id]);
      const current = res.rows[0];
      if (!current || !verifyPassword(String(oldPassword || ""), current.password)) throw new Error("Mot de passe actuel incorrect");
      requireGoodPassword(newPassword);
      await pool.query('UPDATE public.logins SET password = $1 WHERE id = $2', [hashPassword(newPassword), current.id]);
      return true;
    },

    deleteUser: async (_: any, { id }: { id: string }, context: any) => {
      try {
        await pool.query('DELETE FROM public.cardcin WHERE user_id = $1', [id]);
        const tablesRes = await pool.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'paiecurrent_%'`);
        for (const row of tablesRes.rows) {
          try {
            await pool.query(`DELETE FROM public."${row.tablename}" WHERE user_id = $1`, [id]);
          } catch (e) { console.error(e); }
        }
        await pool.query('DELETE FROM public.user_schedules WHERE user_id = $1', [id]);
        await pool.query('DELETE FROM public.retards WHERE user_id = $1', [id]);
        await pool.query('DELETE FROM public.absents WHERE user_id = $1', [id]);
        await pool.query('DELETE FROM public.avances WHERE user_id = $1', [id]);
        await pool.query('DELETE FROM public.extras WHERE user_id = $1', [id]);
        await pool.query('DELETE FROM public.doublages WHERE user_id = $1', [id]);
        const userRes = await pool.query('SELECT username FROM public.users WHERE id = $1', [id]);
        const username = userRes.rows[0]?.username || "Inconnu";
        const result = await pool.query('DELETE FROM public.users WHERE id = $1 RETURNING id', [id]);
        if (result.rows.length > 0) {
          await createNotification('system', "Employé Supprimé", `L'employé ${username} (ID: ${id}) a été supprimé du système.`, null, context.userDone);
        }
        return result.rows.length > 0;
      } catch (e) {
        console.error('Error deleting user:', e);
        throw new Error('Failed to delete user');
      }
    },
    updateUserSchedule: async (_: any, { userId, schedule }: { userId: string, schedule: any }, context: any) => {
      const {
        dim, lun, mar, mer, jeu, ven, sam,
        is_coupure, is_fixed,
        p1_in, p1_out, p2_in, p2_out,
        fixed_in, fixed_out,
        dim_in, dim_out, lun_in, lun_out, mar_in, mar_out, mer_in, mer_out, jeu_in, jeu_out, ven_in, ven_out, sam_in, sam_out
      } = schedule;
      const check = await pool.query('SELECT user_id FROM public.user_schedules WHERE user_id = $1', [userId]);

      if (check.rows.length === 0) {
        const userRes = await pool.query('SELECT username FROM public.users WHERE id = $1', [userId]);
        const username = userRes.rows[0]?.username || "Unknown";
        const res = await pool.query(
          `INSERT INTO public.user_schedules(
            user_id, username, dim, lun, mar, mer, jeu, ven, sam, 
            is_coupure, is_fixed, 
            p1_in, p1_out, p2_in, p2_out, 
            fixed_in, fixed_out,
            dim_in, dim_out, lun_in, lun_out, mar_in, mar_out, mer_in, mer_out, jeu_in, jeu_out, ven_in, ven_out, sam_in, sam_out
          ) 
           VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31) RETURNING *`,
          [
            userId, username,
            dim ?? null, lun ?? null, mar ?? null, mer ?? null, jeu ?? null, ven ?? null, sam ?? null,
            is_coupure ?? false, is_fixed ?? false,
            p1_in ?? '08:00', p1_out ?? '12:00', p2_in ?? '14:00', p2_out ?? '18:00',
            fixed_in ?? '08:00', fixed_out ?? '17:00',
            dim_in ?? '08:00', dim_out ?? '17:00',
            lun_in ?? '08:00', lun_out ?? '17:00',
            mar_in ?? '08:00', mar_out ?? '17:00',
            mer_in ?? '08:00', mer_out ?? '17:00',
            jeu_in ?? '08:00', jeu_out ?? '17:00',
            ven_in ?? '08:00', ven_out ?? '17:00',
            sam_in ?? '08:00', sam_out ?? '17:00'
          ]
        );
        await createNotification('schedule', "Emploi du temps créé", `L'emploi du temps de ${username} a été initialisé.`, userId, context.userDone, `/calendar/all?userId=${userId}`);
        return res.rows[0];
      } else {
        const oldRes = await pool.query('SELECT * FROM public.user_schedules WHERE user_id = $1', [userId]);
        const oldRow = oldRes.rows[0];

        const res = await pool.query(
          `UPDATE public.user_schedules 
           SET dim = COALESCE($2, dim), lun = COALESCE($3, lun), mar = COALESCE($4, mar), 
               mer = COALESCE($5, mer), jeu = COALESCE($6, jeu), ven = COALESCE($7, ven), 
               sam = COALESCE($8, sam), 
               is_coupure = COALESCE($9, is_coupure), 
               p1_in = COALESCE($10, p1_in), p1_out = COALESCE($11, p1_out), 
               p2_in = COALESCE($12, p2_in), p2_out = COALESCE($13, p2_out),
               is_fixed = COALESCE($14, is_fixed),
               fixed_in = COALESCE($15, fixed_in), fixed_out = COALESCE($16, fixed_out),
               dim_in = COALESCE($17, dim_in), dim_out = COALESCE($18, dim_out),
               lun_in = COALESCE($19, lun_in), lun_out = COALESCE($20, lun_out),
               mar_in = COALESCE($21, mar_in), mar_out = COALESCE($22, mar_out),
               mer_in = COALESCE($23, mer_in), mer_out = COALESCE($24, mer_out),
               jeu_in = COALESCE($25, jeu_in), jeu_out = COALESCE($26, jeu_out),
               ven_in = COALESCE($27, ven_in), ven_out = COALESCE($28, ven_out),
               sam_in = COALESCE($29, sam_in), sam_out = COALESCE($30, sam_out)
           WHERE user_id = $1 RETURNING *`,
          [
            userId,
            dim ?? null, lun ?? null, mar ?? null, mer ?? null, jeu ?? null, ven ?? null, sam ?? null,
            is_coupure !== undefined ? is_coupure : null,
            p1_in ?? null, p1_out ?? null, p2_in ?? null, p2_out ?? null,
            is_fixed !== undefined ? is_fixed : null,
            fixed_in ?? null, fixed_out ?? null,
            dim_in ?? null, dim_out ?? null,
            lun_in ?? null, lun_out ?? null,
            mar_in ?? null, mar_out ?? null,
            mer_in ?? null, mer_out ?? null,
            jeu_in ?? null, jeu_out ?? null,
            ven_in ?? null, ven_out ?? null,
            sam_in ?? null, sam_out ?? null
          ]
        );
        const row = res.rows[0];

        // Check for actual changes before notifying
        const changed = JSON.stringify(oldRow) !== JSON.stringify(row);

        if (changed) {
          // Auto-sync current month since schedule changed
          await syncUserMonthAutomatically(userId);
          await createNotification('schedule', "Emploi du temps modifié", `L'emploi du temps de ${row.username} a été mis à jour.`, userId, context.userDone, `/calendar/all?userId=${userId}`);
        }
        return row;
      }
    },
    addAdvance: async (_: any, { montant, user_id, motif, date }: any, context: any) => {
      const userRes = await pool.query('SELECT username FROM public.users WHERE id = $1', [user_id]);
      if (userRes.rows.length === 0) throw new Error("User not found");
      const username = userRes.rows[0].username;

      const dateObj = date ? new Date(date) : new Date();
      const dateStr = dateObj.toISOString().split('T')[0];
      const month = dateObj.toLocaleString('fr-FR', { month: 'long', year: 'numeric' });

      const res = await pool.query(
        `INSERT INTO public.avances(montant, username, user_id, date, month, motif, statut) VALUES($1, $2, $3, $4, $5, $6, 'Validé') RETURNING *`,
        [montant, username, user_id, dateStr, month, motif]
      );

      await recomputePayrollForDate(dateStr, user_id);
      await createNotification('avance', "Nouvelle avance enregistrée", `${username} a reçu une avance de ${montant} TND.`, user_id, context.userDone, `/advances?userId=${user_id}`);

      return {
        ...res.rows[0],
        montant: parseFloat(res.rows[0].montant || 0),
        date: formatDateLocal(res.rows[0].date)
      };
    },
    updateAdvance: async (_: any, { id, date, montant, motif }: any) => {
      const updates = [];
      const params = [id];
      let paramIdx = 2;

      if (date) {
        const dateObj = new Date(date);
        const dateStr = dateObj.toISOString().split('T')[0];
        const month = dateObj.toLocaleString('fr-FR', { month: 'long', year: 'numeric' });
        updates.push(`date = $${paramIdx++}, month = $${paramIdx++} `);
        params.push(dateStr, month);
      }

      if (montant !== undefined && montant !== null) {
        updates.push(`montant = $${paramIdx++} `);
        params.push(montant);
      }

      if (motif !== undefined && motif !== null) {
        updates.push(`motif = $${paramIdx++} `);
        params.push(motif);
      }

      if (updates.length === 0) return null;

      const res = await pool.query(`UPDATE public.avances SET ${updates.join(', ')} WHERE id = $1 RETURNING *`, params);
      if (res.rows.length === 0) throw new Error("Advance not found");

      await recomputePayrollForDate(formatDateLocal(res.rows[0].date) as string, res.rows[0].user_id);

      return {
        ...res.rows[0],
        montant: parseFloat(res.rows[0].montant || 0),
        date: formatDateLocal(res.rows[0].date)
      };
    },
    updateAdvanceStatus: async (_: any, { id, statut }: { id: string, statut: string }, context: any) => {
      const res = await pool.query(`UPDATE public.avances SET statut = $2 WHERE id = $1 RETURNING *`, [id, statut]);
      if (res.rows.length === 0) return null;

      const row = res.rows[0];
      await recomputePayrollForDate(formatDateLocal(row.date) as string, row.user_id);

      if (statut === 'Validé' || statut === 'Payé') {
        await createNotification('avance', "Avance approuvée", `L'avance de ${row.montant} TND for ${row.username} a été ${statut.toLowerCase()}.`, row.user_id, context.userDone, `/advances?userId=${row.user_id}`);
      }

      return {
        ...res.rows[0],
        montant: parseFloat(res.rows[0].montant || 0),
        date: formatDateLocal(res.rows[0].date)
      };
    },
    deleteAdvance: async (_: any, { id }: { id: string }, context: any) => {
      const info = await pool.query('SELECT user_id, date FROM public.avances WHERE id = $1', [id]);
      if (info.rows.length === 0) return false;
      const { user_id, date } = info.rows[0];

      const res = await pool.query('DELETE FROM public.avances WHERE id = $1', [id]);
      await recomputePayrollForDate(formatDateLocal(date) as string, user_id);
      const userRes = await pool.query('SELECT username FROM public.users WHERE id = $1', [user_id]);
      await createNotification('system', "Avance Supprimée", `Une avance pour ${userRes.rows[0]?.username || 'Inconnu'} datée du ${formatDateLocal(date)} a été supprimée.`, user_id, context.userDone);
      return (res.rowCount || 0) > 0;
    },
    addRetard: async (_: any, { user_id, date, reason }: any, context: any) => {
      const userRes = await pool.query('SELECT username FROM public.users WHERE id = $1', [user_id]);
      if (userRes.rows.length === 0) throw new Error("User not found");
      const username = userRes.rows[0].username;

      const res = await pool.query(`INSERT INTO public.retards(user_id, username, date, reason) VALUES($1, $2, $3, $4) RETURNING *`, [user_id, username, date, reason]);

      const dateSQL = formatDateLocal(date);
      const monthKey = dateSQL?.substring(0, 7).replace('-', '_');
      try {
        await pool.query(`UPDATE public."paiecurrent_${monthKey}" SET updated = FALSE WHERE user_id = $1 AND date = $2`, [user_id, dateSQL]);
      } catch (e) { }

      await recomputePayrollForDate(dateSQL as string, user_id);
      invalidateCache();
      await createNotification('pointage', "Action Administrative: Retard Enregistré", `${username} a été marqué en retard le ${formatDateLocal(date)}: ${reason}`, user_id, context.userDone, `/attendance?userId=${user_id}&date=${date}`);
      return { ...res.rows[0], date: formatDateLocal(res.rows[0].date) };
    },
    deleteRetard: async (_: any, { id }: { id: string }, context: any) => {
      const info = await pool.query('SELECT user_id, date FROM public.retards WHERE id = $1', [id]);
      if (info.rows.length === 0) return false;
      const { user_id, date } = info.rows[0];
      const res = await pool.query('DELETE FROM public.retards WHERE id = $1', [id]);

      const dateSQL = formatDateLocal(date);
      const monthKey = dateSQL?.substring(0, 7).replace('-', '_');
      try {
        await pool.query(`UPDATE public."paiecurrent_${monthKey}" SET updated = FALSE WHERE user_id = $1 AND date = $2`, [user_id, dateSQL]);
      } catch (e) { }

      await recomputePayrollForDate(dateSQL as string, user_id);
      invalidateCache();

      const userRes = await pool.query('SELECT username FROM public.users WHERE id = $1', [user_id]);
      await createNotification('system', "Retard Supprimé", `Le retard de ${userRes.rows[0]?.username || 'Inconnu'} pour le ${formatDateLocal(date)} a été supprimé.`, user_id, context.userDone);
      return (res.rowCount || 0) > 0;
    },
    updateRetard: async (_: any, { id, reason }: { id: string, reason: string }, context: any) => {
      const info = await pool.query('SELECT user_id, date FROM public.retards WHERE id = $1', [id]);
      if (info.rows.length === 0) throw new Error("Retard record not found");
      const { user_id, date } = info.rows[0];
      const res = await pool.query('UPDATE public.retards SET reason = $1 WHERE id = $2 RETURNING *', [reason, id]);
      await recomputePayrollForDate(formatDateLocal(date) as string, user_id);
      const row = res.rows[0];
      await createNotification('system', "Retard Modifié", `Le retard de ${row.username} pour le ${formatDateLocal(date)} a été mis à jour: ${reason}`, user_id, context.userDone);
      return { ...row, date: row.date ? formatDateTimeLocal(row.date) : null };
    },
    addAbsent: async (_: any, { user_id, date, type, reason }: any, context: any) => {
      const userRes = await pool.query('SELECT username FROM public.users WHERE id = $1', [user_id]);
      if (userRes.rows.length === 0) throw new Error("User not found");
      const username = userRes.rows[0].username;

      const res = await pool.query(`INSERT INTO public.absents(user_id, username, date, type, reason) VALUES($1, $2, $3, $4, $5) RETURNING *`, [user_id, username, date, type, reason]);

      const dateSQL = formatDateLocal(date);
      const monthKey = dateSQL?.substring(0, 7).replace('-', '_');
      try {
        await pool.query(`UPDATE public."paiecurrent_${monthKey}" SET updated = FALSE WHERE user_id = $1 AND date = $2`, [user_id, dateSQL]);
      } catch (e) { }

      await recomputePayrollForDate(dateSQL as string, user_id);
      invalidateCache();
      await createNotification('pointage', "Action Administrative: Absence Enregistrée", `${username} a été marqué absent (${type}) le ${formatDateLocal(date)}.`, user_id, context.userDone, `/attendance?userId=${user_id}&date=${date}`);
      return { ...res.rows[0], date: formatDateLocal(res.rows[0].date) };
    },
    deleteAbsent: async (_: any, { id }: { id: string }, context: any) => {
      const info = await pool.query('SELECT user_id, date FROM public.absents WHERE id = $1', [id]);
      if (info.rows.length === 0) return false;
      const { user_id, date } = info.rows[0];
      const res = await pool.query('DELETE FROM public.absents WHERE id = $1', [id]);

      const dateSQL = formatDateLocal(date);
      const monthKey = dateSQL?.substring(0, 7).replace('-', '_');
      try {
        await pool.query(`UPDATE public."paiecurrent_${monthKey}" SET updated = FALSE WHERE user_id = $1 AND date = $2`, [user_id, dateSQL]);
      } catch (e) { }

      await recomputePayrollForDate(dateSQL as string, user_id);
      invalidateCache();

      const userRes = await pool.query('SELECT username FROM public.users WHERE id = $1', [user_id]);
      await createNotification('system', "Absence Supprimée", `L'absence de ${userRes.rows[0]?.username || 'Inconnu'} pour le ${formatDateLocal(date)} a été supprimée.`, user_id, context.userDone);
      return (res.rowCount || 0) > 0;
    },
    updateAbsent: async (_: any, { id, type, reason }: { id: string, type?: string, reason?: string }) => {
      const info = await pool.query('SELECT user_id, date FROM public.absents WHERE id = $1', [id]);
      if (info.rows.length === 0) throw new Error("Absent record not found");
      const { user_id, date } = info.rows[0];

      const updates = [];
      const params: any[] = [id];
      let pIdx = 2;
      if (type !== undefined) { updates.push(`type = $${pIdx++} `); params.push(type); }
      if (reason !== undefined) { updates.push(`reason = $${pIdx++} `); params.push(reason); }

      const res = await pool.query(`UPDATE public.absents SET ${updates.join(', ')} WHERE id = $1 RETURNING *`, params);
      await recomputePayrollForDate(formatDateLocal(date) as string, String(user_id));
      return { ...res.rows[0], date: formatDateLocal(res.rows[0].date) };
    },
    addExtra: async (_: any, { user_id, montant, date_extra, motif }: any, context: any) => {
      // Use a subquery to insert with username in one go for speed
      const res = await pool.query(
        `INSERT INTO public.extras(user_id, username, montant, date_extra, motif) 
         SELECT id, username, $2, $3, $4 FROM public.users WHERE id = $1 
         RETURNING *`,
        [user_id, montant, date_extra, motif]
      );

      if (res.rows.length === 0) throw new Error("User not found or insertion failed");
      const row = res.rows[0];

      // Run recompute and notification in parallel
      await Promise.all([
        recomputePayrollForDate(formatDateLocal(date_extra) as string, String(user_id)),
        createNotification('payment', "Nouveau paiement (Extra)", `${row.username} a reçu un extra de ${montant} TND pour: ${motif || 'Non spécifié'}`, user_id, context.userDone, `/payroll?userId=${user_id}`)
      ]);

      return { ...row, montant: parseFloat(row.montant || 0), date_extra: formatDateTimeLocal(row.date_extra) };
    },
    deleteExtra: async (_: any, { id }: { id: string }, context: any) => {
      const info = await pool.query('SELECT user_id, date_extra FROM public.extras WHERE id = $1', [id]);
      if (info.rows.length === 0) return false;
      const { user_id, date_extra } = info.rows[0];
      const res = await pool.query('DELETE FROM public.extras WHERE id = $1', [id]);
      await recomputePayrollForDate(formatDateLocal(date_extra) as string, String(user_id));
      const userRes = await pool.query('SELECT username FROM public.users WHERE id = $1', [user_id]);
      await createNotification('system', "Paiement Extra Supprimé", `Le paiement extra pour ${userRes.rows[0]?.username || 'Inconnu'} du ${formatDateLocal(date_extra)} a été supprimé.`, user_id, context.userDone);
      return (res.rowCount || 0) > 0;
    },
    updateExtra: async (_: any, { id, montant, motif, date_extra }: { id: string, montant?: number, motif?: string, date_extra?: string }, context: any) => {
      const info = await pool.query('SELECT user_id, date_extra FROM public.extras WHERE id = $1', [id]);
      if (info.rows.length === 0) throw new Error("Extra record not found");
      const { user_id, date_extra: oldDate } = info.rows[0];

      const updates = [];
      const params: any[] = [id];
      let pIdx = 2;
      if (montant !== undefined) { updates.push(`montant = $${pIdx++} `); params.push(montant); }
      if (motif !== undefined) { updates.push(`motif = $${pIdx++} `); params.push(motif); }
      if (date_extra !== undefined) { updates.push(`date_extra = $${pIdx++} `); params.push(date_extra); }

      const res = await pool.query(`UPDATE public.extras SET ${updates.join(', ')} WHERE id = $1 RETURNING *`, params);

      // Sync old date if date changed
      if (date_extra && formatDateLocal(date_extra) !== formatDateLocal(oldDate)) {
        await recomputePayrollForDate(formatDateLocal(oldDate) as string, String(user_id));
      }
      // Sync (new) date
      await recomputePayrollForDate(formatDateLocal(date_extra || oldDate) as string, String(user_id));

      const row = res.rows[0];
      return { ...row, montant: parseFloat(row.montant || 0), date_extra: formatDateTimeLocal(row.date_extra) };
    },
    addDoublage: async (_: any, { user_id, montant, date }: any, context: any) => {
      // Use subquery for speed
      const res = await pool.query(
        `INSERT INTO public.doublages(user_id, username, montant, date) 
         SELECT id, username, $2, $3 FROM public.users WHERE id = $1 
         RETURNING *`,
        [user_id, montant, date]
      );

      if (res.rows.length === 0) throw new Error("User not found or insertion failed");
      const row = res.rows[0];

      await Promise.all([
        recomputePayrollForDate(formatDateLocal(date) as string, String(user_id)),
        createNotification('payment', "Nouveau paiement (Doublage)", `${row.username} a reçu un doublage de ${montant} TND.`, user_id, context.userDone, `/payroll?userId=${user_id}`)
      ]);

      return { ...row, montant: parseFloat(row.montant || 0), date: formatDateTimeLocal(row.date) };
    },
    deleteDoublage: async (_: any, { id }: { id: string }) => {
      const info = await pool.query('SELECT user_id, date FROM public.doublages WHERE id = $1', [id]);
      if (info.rows.length === 0) return false;
      const { user_id, date } = info.rows[0];
      const res = await pool.query('DELETE FROM public.doublages WHERE id = $1', [id]);
      await recomputePayrollForDate(formatDateLocal(date) as string, String(user_id));
      return (res.rowCount || 0) > 0;
    },
    updateDoublage: async (_: any, { id, montant, date }: { id: string, montant?: number, date?: string }) => {
      const info = await pool.query('SELECT user_id, date FROM public.doublages WHERE id = $1', [id]);
      if (info.rows.length === 0) throw new Error("Doublage record not found");
      const { user_id, date: oldDate } = info.rows[0];

      const updates = [];
      const params: any[] = [id];
      let pIdx = 2;
      if (montant !== undefined) { updates.push(`montant = $${pIdx++} `); params.push(montant); }
      if (date !== undefined) { updates.push(`date = $${pIdx++} `); params.push(date); }

      const res = await pool.query(`UPDATE public.doublages SET ${updates.join(', ')} WHERE id = $1 RETURNING *`, params);

      // Sync old date if date changed
      if (date && formatDateLocal(date) !== formatDateLocal(oldDate)) {
        await recomputePayrollForDate(formatDateLocal(oldDate) as string, String(user_id));
      }
      // Sync (new) date
      await recomputePayrollForDate(formatDateLocal(date || oldDate) as string, String(user_id));

      const row = res.rows[0];
      return { ...row, montant: parseFloat(row.montant || 0), date: formatDateTimeLocal(row.date) };
    },
    initPayrollMonth: async (_: any, { month }: { month: string }) => {
      return await initializePayrollTable(month);
    },
    updatePayrollRecord: async (_: any, { month, id, input }: any, context: any) => {
      const tableName = `paiecurrent_${month}`;

      // 1. Get existing record (full row) to know user_id/date and old values for the log
      const record = (await pool.query(`SELECT * FROM public."${tableName}" WHERE id = $1`, [id])).rows[0];
      if (!record) throw new Error("Payroll record not found");

      const { user_id, username, date } = record;
      const dateSQL = formatDateLocal(date);
      const oldValues = { ...record }; // snapshot before edit, for audit log

      // 2. Clear caches to ensure fresh data across the dashboard/other pages
      invalidateCache();

      // 3. Mark this record as manually updated FIRST, so it won't be overwritten during recompute
      const updateResult = await pool.query(`UPDATE public."${tableName}" SET updated = TRUE WHERE id = $1`, [id]);

      // 4. Recompute everything for that date based on machine data/master tables
      // This will now skip this record since updated = TRUE (for past days)
      await recomputePayrollForDate(dateSQL as string, String(user_id));

      // 5. Then apply manual overrides from the fiche (these "win" for this specific record)

      const updates: string[] = [];
      const params: any[] = [id];
      let i = 2;

      for (const [key, val] of Object.entries(input)) {
        if (key === 'id') continue;
        updates.push(`"${key}" = $${i++}`);
        if (key === 'retard') params.push(parseInt(String(val || 0)));
        else params.push(val);
      }

      if (updates.length > 0) {
        await pool.query(`UPDATE public.\"${tableName}\" SET ${updates.join(', ')} WHERE id = $1`, params);
      }

      // 5b. Build a human-readable audit log of what the manager changed on this line.
      try {
        const manager = context?.userDone || "Système";
        const num = (v: any) => parseFloat(String(v ?? 0)) || 0;
        const entries: string[] = [];

        // Money / count fields: "ajouté", "modifié", "supprimé"
        const moneyFields: { key: string; label: string; unit: string }[] = [
          { key: 'extra', label: 'un extra', unit: 'DT' },
          { key: 'prime', label: 'une prime', unit: 'DT' },
          { key: 'acompte', label: 'un acompte', unit: 'DT' },
          { key: 'doublage', label: 'un doublage', unit: 'DT' },
          { key: 'infraction', label: 'une infraction', unit: 'DT' },
          { key: 'mise_a_pied', label: 'une mise à pied', unit: 'jour(s)' },
        ];
        for (const f of moneyFields) {
          if ((input as any)[f.key] === undefined) continue;
          const oldV = num(oldValues[f.key]);
          const newV = num((input as any)[f.key]);
          if (oldV === newV) continue;
          if (oldV === 0 && newV > 0) entries.push(`a ajouté ${f.label} de ${newV} ${f.unit}`);
          else if (newV === 0 && oldV > 0) entries.push(`a supprimé ${f.label} de ${oldV} ${f.unit}`);
          else entries.push(`a modifié ${f.label} de ${oldV} à ${newV} ${f.unit}`);
        }

        // Retard (minutes)
        if ((input as any).retard !== undefined) {
          const oldV = num(oldValues.retard), newV = num((input as any).retard);
          if (oldV !== newV) {
            if (oldV === 0 && newV > 0) entries.push(`a ajouté un retard de ${newV} min`);
            else if (newV === 0 && oldV > 0) entries.push(`a supprimé un retard de ${oldV} min`);
            else entries.push(`a modifié le retard de ${oldV} à ${newV} min`);
          }
        }

        // Présence
        if ((input as any).present !== undefined) {
          const oldV = num(oldValues.present), newV = num((input as any).present);
          if (oldV !== newV) {
            const lbl = (v: number) => v >= 1 ? 'Présent' : (v === 0 ? 'Absent' : `Présence ${v}`);
            entries.push(`a changé le statut: ${lbl(oldV)} → ${lbl(newV)}`);
          }
        }

        // Time fields
        const timeFields: { key: string; label: string }[] = [
          { key: 'clock_in', label: "l'entrée" },
          { key: 'clock_out', label: 'la sortie' },
          { key: 'p1_in', label: 'P1 entrée' }, { key: 'p1_out', label: 'P1 sortie' },
          { key: 'p2_in', label: 'P2 entrée' }, { key: 'p2_out', label: 'P2 sortie' },
        ];
        for (const f of timeFields) {
          if ((input as any)[f.key] === undefined) continue;
          const oldV = oldValues[f.key] || "";
          const newV = (input as any)[f.key] || "";
          if (oldV === newV) continue;
          if (!oldV && newV) entries.push(`a défini ${f.label} à ${newV}`);
          else if (oldV && !newV) entries.push(`a effacé ${f.label}`);
          else entries.push(`a modifié ${f.label}: ${oldV} → ${newV}`);
        }

        // Remarque
        if ((input as any).remarque !== undefined && (input as any).remarque !== (oldValues.remarque || null)) {
          const newR = (input as any).remarque;
          if (newR) entries.push(`a modifié la remarque: "${newR}"`);
          else entries.push(`a effacé la remarque`);
        }

        // Net override
        if ((input as any).salaire_net !== undefined) {
          // A net typed by hand is no longer « the net written by the payment ».
          await pool.query(`UPDATE public."${tableName}" SET net_frozen = FALSE WHERE id = $1`, [id]).catch(() => { });
          const oldV = num(oldValues.salaire_net), newV = num((input as any).salaire_net);
          if (oldV !== newV) {
            if (newV > 0) entries.push(`a forcé le net à ${newV} DT`);
            else entries.push(`a rétabli le calcul automatique du net`);
          }
        }

        if (entries.length > 0) {
          const existingLog = (() => {
            try { return oldValues.log ? JSON.parse(oldValues.log) : []; } catch { return []; }
          })();
          const ts = new Date().toISOString();
          const newLogItems = entries.map(action => ({ ts, manager, action }));
          const merged = [...(Array.isArray(existingLog) ? existingLog : []), ...newLogItems];
          await pool.query(`UPDATE public."${tableName}" SET log = $1 WHERE id = $2`, [JSON.stringify(merged), id]);
        }
      } catch (logErr) {
        console.error("Audit log build error:", logErr);
      }

      const payrollUrl = dateSQL ? `/payroll/fiche/${user_id}?month=${dateSQL.substring(0, 7).replace('-', '_')}` : `/payroll/fiche/${user_id}`;
      await createNotification('system', "Mise à jour Fiche de Présence", `La fiche de présence de ${username} pour le ${dateSQL} a été mise à jour par un manageur.`, user_id, null, payrollUrl);

      // 5. Sync back to master tables based on input (persists the manual overrides)

      // ABSENTS Sync (Presence / Remarque / Mise à pied)
      {
        const n = (v: any) => parseFloat(String(v ?? 0)) || 0;
        const pres = input.present !== undefined ? n(input.present) : n(oldValues.present);
        const map = input.mise_a_pied !== undefined ? n(input.mise_a_pied) : n(oldValues.mise_a_pied);
        const changed =
          (input.present !== undefined && n(input.present) !== n(oldValues.present)) ||
          (input.mise_a_pied !== undefined && n(input.mise_a_pied) !== n(oldValues.mise_a_pied)) ||
          (input.remarque !== undefined && pres < 1 && String(input.remarque || '') !== String(oldValues.remarque || ''));
        if (changed) {
          const check = await pool.query('SELECT id, type, reason FROM public.absents WHERE user_id = $1 AND date::date = $2::date ORDER BY id', [user_id, dateSQL]);
          const cur = check.rows[0];
          if (map <= 0 && pres >= 1) {
            // Present: no line in the absence register (it used to write a « Présent » absence).
            if (cur) await pool.query('DELETE FROM public.absents WHERE user_id = $1 AND date::date = $2::date', [user_id, dateSQL]);
          } else {
            const type = map > 0 ? 'Mise à pied'
              : (cur && !['Présent', 'Mise à pied'].includes(cur.type) ? cur.type : 'Injustifié');
            const reason = input.remarque || (map > 0 ? `${map} jours` : (cur?.reason && cur.type === type ? cur.reason : type));
            if (cur) await pool.query('UPDATE public.absents SET type = $1, reason = $2, auto = FALSE WHERE id = $3', [type, reason, cur.id]);
            else await pool.query('INSERT INTO public.absents(user_id, username, date, type, reason) VALUES($1, $2, $3, $4, $5)', [user_id, username, dateSQL, type, reason]);
          }
        }
      }

      // RETARDS Sync
      if (input.retard !== undefined) {
        const check = await pool.query('SELECT id FROM public.retards WHERE user_id = $1 AND date::date = $2::date', [user_id, dateSQL]);
        if (input.retard > 0) {
          // Use provided remark as reason if available, otherwise use "X min"
          const reason = input.remarque || `${input.retard} min`;
          if (check.rows.length > 0) {
            await pool.query('UPDATE public.retards SET reason = $1, auto = FALSE WHERE id = $2', [reason, check.rows[0].id]);
            for (let k = 1; k < check.rows.length; k++) {
              await pool.query('DELETE FROM public.retards WHERE id = $1', [check.rows[k].id]);
            }
          } else {
            await pool.query('INSERT INTO public.retards(user_id, username, date, reason) VALUES($1, $2, $3, $4)', [user_id, username, dateSQL, reason]);
          }
        } else if (check.rows.length > 0) {
          // If retard is 0 or less, we remove the record to clear the 'Retard' status
          await pool.query('DELETE FROM public.retards WHERE user_id = $1 AND date::date = $2::date', [user_id, dateSQL]);
        }
      }

      // EXTRAS Sync (Extra / Prime / Infraction)
      // Note: We create/update specific records in 'extras' table
      const syncExtra = async (val: number | undefined, label: string) => {
        if (val === undefined) return;
        const motifPrefix = label.toLowerCase();
        const check = await pool.query(`SELECT id FROM public.extras WHERE user_id = $1 AND date_extra::date = $2::date AND LOWER(motif) LIKE $3`, [user_id, dateSQL, `${motifPrefix}%`]);
        const motif = (label === 'Extra') ? 'Extra' : label;

        // For non-infractions, value of 0 means we remove the record entirely.
        // For infractions, value of 0 is a manual override to cancel automatic penalties.
        if (val === 0 && label !== 'Infraction') {
          if (check.rows.length > 0) {
            for (const r of check.rows) {
              await pool.query('DELETE FROM public.extras WHERE id = $1', [r.id]);
            }
          }
          return;
        }

        if (check.rows.length > 0) {
          // Update the first one to the new value
          await pool.query('UPDATE public.extras SET montant = $1, motif = $2 WHERE id = $3', [val, motif, check.rows[0].id]);
          // Cleanup any duplicates that might have been created
          for (let k = 1; k < check.rows.length; k++) {
            await pool.query('DELETE FROM public.extras WHERE id = $1', [check.rows[k].id]);
          }
        } else {
          // No record exists yet, create one
          await pool.query('INSERT INTO public.extras(user_id, username, montant, date_extra, motif) VALUES($1, $2, $3, $4, $5)', [user_id, username, val, dateSQL, motif]);
        }
      };

      await syncExtra(input.extra, 'Extra');
      await syncExtra(input.prime, 'Prime');

      // Update Manual Infraction directly (Override Semantics)
      // If input.infraction is provided, we save it as the value in Extras.
      // recomputePayrollForDate will prioritize this value over the automatic one.
      // Determine authoritative Retard value to calculate Auto Part correctly
      let effectiveRetard = (record.retard || 0);

      // 1. Prefer Input (Manual Edit)
      if (input.retard !== undefined) {
        effectiveRetard = input.retard;
      } else {
        // 2. Fallback to Retards table (Source of Truth) because paiecurrent.retard might be stale/zero
        const retardCheck = await pool.query('SELECT reason FROM public.retards WHERE user_id = $1 AND date::date = $2::date', [user_id, dateSQL]);
        if (retardCheck.rows.length > 0) {
          const match = retardCheck.rows[0].reason?.match(/(\d+)\s*min/);
          if (match) effectiveRetard = parseInt(match[1]);
        }
      }

      // Update Manual Infraction directly (Override Semantics)
      // Save the exact value provided by the user. 
      // recomputePayrollForDate is configured to use this value and ignore the automatic penalty if this record exists.
      if (input.infraction !== undefined) {
        await syncExtra(input.infraction, 'Infraction');
      }

      // AVANCES Sync (Acompte)
      if (input.acompte !== undefined) {
        const check = await pool.query('SELECT id FROM public.avances WHERE user_id = $1 AND date::date = $2::date', [user_id, dateSQL]);
        if (input.acompte > 0) {
          const month = new Date(dateSQL as string).toLocaleString('fr-FR', { month: 'long', year: 'numeric' });
          if (check.rows.length > 0) {
            await pool.query('UPDATE public.avances SET montant = $1, statut = $2 WHERE id = $3', [input.acompte, 'Validé', check.rows[0].id]);
            if (check.rows.length > 1) {
              for (let k = 1; k < check.rows.length; k++) {
                await pool.query('DELETE FROM public.avances WHERE id = $1', [check.rows[k].id]);
              }
            }
          } else {
            await pool.query('INSERT INTO public.avances(user_id, username, montant, date, month, motif, statut) VALUES($1, $2, $3, $4, $5, $6, $7)',
              [user_id, username, input.acompte, dateSQL, month, 'Avance sur salaire (Fiche)', 'Validé']);
          }
        } else if (check.rows.length > 0) {
          await pool.query('DELETE FROM public.avances WHERE user_id = $1 AND date::date = $2::date', [user_id, dateSQL]);
        }
      }

      // Doublage Sync
      if (input.doublage !== undefined) {
        const check = await pool.query('SELECT id FROM public.doublages WHERE user_id = $1 AND date::date = $2::date', [user_id, dateSQL]);
        if (input.doublage > 0) {
          if (check.rows.length > 0) {
            await pool.query('UPDATE public.doublages SET montant = $1 WHERE id = $2', [input.doublage, check.rows[0].id]);
          } else {
            await pool.query('INSERT INTO public.doublages(user_id, username, montant, date) VALUES($1, $2, $3, $4)', [user_id, username, input.doublage, dateSQL]);
          }
        } else if (check.rows.length > 0) {
          await pool.query('DELETE FROM public.doublages WHERE id = $1', [check.rows[0].id]);
        }
      }

      // 6. Recalculate clock_in time only when a positive retard is set.
      // A retard of 0 means no late arrival, so we must NOT fabricate a clock-in
      // (this previously wrote the shift start, e.g. 07:00, whenever any other
      // field was edited, because the frontend always sends retard).
      if (input.retard !== undefined && input.retard > 0) {
        // Fetch user schedule to determine shift type
        const scheduleRes = await pool.query('SELECT * FROM public.user_schedules WHERE user_id = $1', [user_id]);
        const schedule = scheduleRes.rows[0];

        if (schedule) {
          const targetDate = new Date(dateSQL as string + 'T12:00:00');
          const dayOfWeekIndex = targetDate.getDay();
          const dayCols = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
          const dayCol = dayCols[dayOfWeekIndex];
          let shiftType = schedule[dayCol] || "Repos";

          // Get user info for department check
          const userRes = await pool.query('SELECT "département" as departement FROM public.users WHERE id = $1', [user_id]);
          const userDept = userRes.rows[0]?.departement;

          // Entry hour = planned start of that day + the lateness typed by the manager.
          // The pointeuse's own punches are never rewritten.
          const typedIn = input.clock_in !== undefined && String(input.clock_in || '') !== String(oldValues.clock_in || '');
          const planned = (schedule.is_fixed || hasOwnHours(schedule)) ? String(schedule[`${dayCol}_in`] || schedule.fixed_in || '').slice(0, 5) : '';
          let start = /^\d{2}:\d{2}$/.test(planned) ? planned : '';
          if (!start && shiftType !== "Repos") start = userDept === 'Chef_Cuisine' ? '11:00' : (shiftType === "Soir" ? '16:00' : '07:00');
          if (start && !typedIn) {
            const [sh, sm] = start.split(':').map(Number);
            const total = (sh * 60 + sm + Math.round(Number(input.retard))) % 1440;
            const newClockIn = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
            await pool.query(`UPDATE public."${tableName}" SET clock_in = $1 WHERE id = $2`, [newClockIn, id]);
          }
        }
      }

      const finalRes = await pool.query(`SELECT * FROM public."${tableName}" WHERE id = $1`, [id]);
      return { ...finalRes.rows[0], date: formatDateLocal(finalRes.rows[0].date) };
    },
    uploadCinCard: async (_: any, { userId, cinPhotoFront, cinPhotoBack }: { userId: string, cinPhotoFront?: string, cinPhotoBack?: string }) => {
      const check = await pool.query('SELECT id FROM public.cardcin WHERE user_id = $1', [userId]);

      if (check.rows.length > 0) {
        const updates = [];
        const params = [userId];
        let paramIndex = 2;

        if (cinPhotoFront) {
          updates.push(`cin_photo_front = $${paramIndex++} `);
          params.push(cinPhotoFront);
        }
        if (cinPhotoBack) {
          updates.push(`cin_photo_back = $${paramIndex++} `);
          params.push(cinPhotoBack);
        }

        if (updates.length > 0) {
          updates.push(`uploaded_at = CURRENT_TIMESTAMP`);
          const res = await pool.query(`UPDATE public.cardcin SET ${updates.join(', ')} WHERE user_id = $1 RETURNING *`, params);
          return res.rows[0];
        }
        return check.rows[0];
      } else {
        const res = await pool.query(`INSERT INTO public.cardcin(user_id, cin_photo_front, cin_photo_back) VALUES($1, $2, $3) RETURNING *`, [userId, cinPhotoFront || null, cinPhotoBack || null]);
        return res.rows[0];
      }
    },
    syncAttendance: async (_: any, { date, userId, month }: { date?: string, userId?: string, month?: string }) => {
      // Last week's planning is kept before the new week replaces it, then this week's.
      await keepWeekSchedules(true).catch(() => { });
      // A weekly planning imported in advance starts on its Monday.
      await applyDueWeeks().catch(() => { });
      await keepWeekSchedules(false).catch(() => { });
      // Monthly Cleanup Check
      const now = new Date();
      if (now.getDate() === 1 || Math.random() < 0.05) {
        await cleanOldNotifications();
      }

      if (userId && month) {
        // Targeted Full-Month sync for one user
        const tableName = `paiecurrent_${month}`;
        if (!/^\d{4}_\d{2}$/.test(month)) throw new Error("Format de mois invalide");

        const [y, mIdx] = month.split('_').map(Number);
        const daysInMonth = new Date(y, mIdx, 0).getDate();
        const start = `${y}-${String(mIdx).padStart(2, '0')}-01`;
        const endDay = new Date(y, mIdx, 1);
        const end = endDay.toISOString().split('T')[0];

        // Aggressive cleanup: remove all non-manual overlay records for this user/month
        await pool.query(`
          DELETE FROM public.absents 
          WHERE user_id = $1 
          AND date >= $2 AND date < $3 
          AND auto = TRUE
        `, [userId, start, end]);

        await pool.query(`
          DELETE FROM public.retards 
          WHERE user_id = $1 
          AND date >= $2 AND date < $3 
          AND auto = TRUE
        `, [userId, start, end]);

        for (let d = 1; d <= daysInMonth; d++) {
          const dStr = `${y}-${String(mIdx).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          await recomputePayrollForDate(dStr, String(userId));
        }
        invalidateCache();
        return true;
      }

      const todayStr = date || formatDateLocal(new Date()) as string;
      const nowTs = Date.now();
      const lastSync = lastSyncThrottle.get(todayStr);
      if (lastSync && nowTs - lastSync < 60000) { // Throttle: 1 minute
        // If it's a manual date, bypass throttle
        if (!date) return true;
      }
      if (!date) lastSyncThrottle.set(todayStr, nowTs);

      // Default: Only sync Today and Yesterday for performance.
      const daysToSync = 2;
      const syncPromises = [];
      const baseDate = new Date(todayStr + 'T12:00:00');

      for (let i = 0; i < daysToSync; i++) {
        const d = new Date(baseDate);
        d.setDate(d.getDate() - i);
        syncPromises.push(recomputePayrollForDate(formatDateLocal(d) as string));
      }

      await Promise.all(syncPromises);
      invalidateCache();
      return true;
    },
    migratePayrollUpdatedColumn: async (_: any, { month }: { month: string }) => {
      const tableName = `paiecurrent_${month}`;
      try {
        await pool.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS updated BOOLEAN DEFAULT FALSE`);
        return true;
      } catch (err) {
        console.error(`Error adding updated column to ${tableName}:`, err);
        throw err;
      }
    },
    markNotificationsAsRead: async (_: any, { userId, onlyMachine }: { userId: string, onlyMachine?: boolean }) => {
      console.log(`[Mutation] markNotificationsAsRead. userId: ${userId}, onlyMachine: ${onlyMachine}`);
      let role = '';
      let dbId = userId;
      let isLoginId = userId.startsWith('login-');
      let isUserId = userId.startsWith('user-');

      // Normalize ID
      if (isLoginId) dbId = userId.replace('login-', '');
      else if (isUserId) dbId = userId.replace('user-', '');

      // Strategy: Try to determine role accurately based on ID hint
      if (isLoginId) {
        const loginRes = await pool.query('SELECT role FROM public.logins WHERE id = $1', [dbId]);
        role = loginRes.rows[0]?.role;
      } else if (isUserId) {
        const userRes = await pool.query('SELECT role FROM public.users WHERE id = $1', [dbId]);
        role = userRes.rows[0]?.role;
      } else {
        // No prefix? Try Logins first (Admin priority), then Users
        const loginRes = await pool.query('SELECT role FROM public.logins WHERE id = $1', [dbId]);
        if (loginRes.rows.length > 0) {
          role = loginRes.rows[0].role;
        } else {
          const userRes = await pool.query('SELECT role FROM public.users WHERE id = $1', [dbId]);
          role = userRes.rows[0]?.role;
        }
      }

      const normalizedRole = (role || '').toLowerCase();
      const effectiveRole = (userId === '1' || userId === 'user-1') ? 'admin' : normalizedRole;

      if (['admin', 'manager', 'administrateur', 'superadmin'].includes(effectiveRole)) {
        if (onlyMachine) {
          // Specifically clear only Machine notifications
          await pool.query("UPDATE public.notifications SET read = TRUE WHERE user_done = 'Machine ZKTeco'");
        } else {
          // Clear everything EXCEPT Machine notifications (which have their own bell/page)
          await pool.query("UPDATE public.notifications SET read = TRUE WHERE user_done != 'Machine ZKTeco' OR user_done IS NULL");
        }
      } else {
        // Regular users clear their own
        if (!isNaN(Number(dbId))) {
          if (onlyMachine) {
            await pool.query("UPDATE public.notifications SET read = TRUE WHERE (user_id = $1 OR user_id IS NULL) AND user_done = 'Machine ZKTeco'", [dbId]);
          } else {
            await pool.query("UPDATE public.notifications SET read = TRUE WHERE (user_id = $1 OR user_id IS NULL) AND (user_done != 'Machine ZKTeco' OR user_done IS NULL)", [dbId]);
          }
        }
      }
      return true;
    },
    markNotificationAsRead: async (_: any, { id }: { id: string }) => {
      await pool.query('UPDATE public.notifications SET read = TRUE WHERE id = $1', [id]);
      return true;
    },
    markNotificationsListAsRead: async (_: any, { ids }: { ids: string[] }) => {
      console.log(`[Mutation] markNotificationsListAsRead initiated. Count: ${ids?.length}`);

      if (!ids || ids.length === 0) {
        console.log("[Mutation] No IDs provided, skipping.");
        return true;
      }

      // Log the first few IDs for debugging data type/format
      console.log(`[Mutation] Sample IDs: ${JSON.stringify(ids.slice(0, 3))}`);

      // We will loop and process. NOTE: We assume IDs are valid integers or string-integers.
      let successCount = 0;
      let failCount = 0;

      for (const rawId of ids) {
        try {
          // We use the raw ID. Postgres is smart enough to cast '123' to integer 123.
          // If rawId is 'undefined' or empty, we skip.
          if (!rawId) continue;

          await pool.query('UPDATE public.notifications SET read = TRUE WHERE id = $1', [rawId]);
          successCount++;
        } catch (err) {
          console.error(`[Mutation] Failed to update notification ID: ${rawId}`, err);
          failCount++;
        }
      }

      console.log(`[Mutation] Completed. Success: ${successCount}, Failed: ${failCount}`);
      return true;
    },
    deleteOldNotifications: async () => {
      await cleanOldNotifications();
      return true;
    },
    pardonLate: async (_: any, { userId, date }: { userId: string, date: string }, context: any) => {
      const dateSQL = formatDateLocal(date);
      if (!dateSQL) throw new Error("Invalid date format");
      const monthKey = dateSQL.substring(0, 7).replace('-', '_');
      const tableName = `paiecurrent_${monthKey}`;

      await initializePayrollTable(monthKey);

      let record = (await pool.query(`SELECT * FROM public."${tableName}" WHERE user_id = $1 AND date = $2`, [userId, dateSQL])).rows[0];
      if (!record) {
        await recomputePayrollForDate(dateSQL, userId);
        record = (await pool.query(`SELECT * FROM public."${tableName}" WHERE user_id = $1 AND date = $2`, [userId, dateSQL])).rows[0];
      }
      if (!record) throw new Error("Payroll record not found for this user and date.");

      const scheduleRes = await pool.query('SELECT * FROM public.user_schedules WHERE user_id = $1', [userId]);
      const schedule = scheduleRes.rows[0];
      const userRes = await pool.query('SELECT username, "département" as departement FROM public.users WHERE id = $1', [userId]);
      if (userRes.rows.length === 0) throw new Error("User not found");
      const { username, departement } = userRes.rows[0];

      let targetClockIn = record.clock_in;
      let targetClockOut = record.clock_out;

      const isAbsent = record.present === 0;

      if (schedule) {
        const dayOfWeekIndex = new Date(dateSQL + 'T12:00:00').getDay();
        const dayCols = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
        const shiftType = schedule[dayCols[dayOfWeekIndex]] || "Matin";

        const hm = (v: any) => { const t = String(v || '').slice(0, 5); return /^\d{2}:\d{2}$/.test(t) ? t : ''; };
        const dc = dayCols[dayOfWeekIndex];
        const plannedIn = (schedule.is_fixed || hasOwnHours(schedule)) ? hm(schedule[`${dc}_in`] || schedule.fixed_in) : '';
        const plannedOut = (schedule.is_fixed || hasOwnHours(schedule)) ? hm(schedule[`${dc}_out`] || schedule.fixed_out) : '';
        if (plannedIn) {
          targetClockIn = plannedIn;
          if (isAbsent && !targetClockOut && plannedOut) targetClockOut = plannedOut;
        } else if (departement === 'Chef_Cuisine') {
          targetClockIn = "11:00";
          if (isAbsent && !targetClockOut) targetClockOut = "22:00";
        } else {
          if (shiftType === "Soir") {
            targetClockIn = "16:00";
            if (isAbsent && !targetClockOut) targetClockOut = "23:00";
          } else {
            targetClockIn = "07:00";
            if (isAbsent && !targetClockOut) targetClockOut = "16:00";
          }
        }

        // Only override clock_out if user is already finished or if they specifically left early causing issues
        // If Matin shift normally ends at 16:00
        if (!plannedIn && isAbsent && shiftType === "Matin" && targetClockOut && targetClockOut < "16:00") {
          targetClockOut = "16:00";
        }
      }

      await pool.query(
        `UPDATE public."${tableName}" 
         SET present = 1, retard = 0, infraction = 0, clock_in = $2, clock_out = $3, remarque = 'Pardonné', updated = TRUE 
         WHERE id = $1`,
        [record.id, targetClockIn, targetClockOut]
      );

      await pool.query('DELETE FROM public.retards WHERE user_id = $1 AND date::date = $2::date', [userId, dateSQL]);
      await pool.query('DELETE FROM public.absents WHERE user_id = $1 AND date::date = $2::date', [userId, dateSQL]);
      await pool.query(`DELETE FROM public.extras WHERE user_id = $1 AND date_extra::date = $2::date AND LOWER(motif) LIKE 'infraction%'`, [userId, dateSQL]);

      const actionType = isAbsent ? "L'absence" : "Le retard";
      await createNotification('system', "Pointage Pardonné", `${actionType} de ${username} pour le ${dateSQL} a été annulé (Pardon).`, userId, context.userDone);
      invalidateCache();

      const final = await pool.query(`SELECT * FROM public."${tableName}" WHERE id = $1`, [record.id]);
      return { ...final.rows[0], date: formatDateLocal(final.rows[0].date) };
    },
    payUser: async (_: any, { month, userId, netSalary }: { month: string, userId: string, netSalary?: number }, context: any) => {
      const tableName = `paiecurrent_${month}`;

      try {
        // 1. Mark all records for this user in this month as paid
        await pool.query(
          `UPDATE public."${tableName}" SET paid = true WHERE user_id = $1`,
          [userId]
        );

        // 2. The net of the payment is kept on the first line of the month, flagged as « written by the
        // payment » so that cancelling the payment gives the automatic calculation back. A net typed by
        // hand beforehand is left alone.
        await pool.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS net_frozen BOOLEAN DEFAULT FALSE`);
        const typed = await pool.query(`SELECT 1 FROM public."${tableName}" WHERE user_id = $1 AND COALESCE(salaire_net, 0) > 0 AND COALESCE(net_frozen, FALSE) = FALSE LIMIT 1`, [userId]);
        if (netSalary !== undefined && netSalary !== null && typed.rows.length === 0) {
          const firstRecord = await pool.query(
            `SELECT id FROM public."${tableName}" WHERE user_id = $1 ORDER BY date ASC LIMIT 1`,
            [userId]
          );
          if (firstRecord.rows.length > 0) {
            await pool.query(
              `UPDATE public."${tableName}" SET salaire_net = $1, net_frozen = TRUE WHERE id = $2`,
              [netSalary, firstRecord.rows[0].id]
            );
          }
        }

        // Get username for notification
        const userRes = await pool.query('SELECT username FROM public.users WHERE id = $1', [userId]);
        const username = userRes.rows[0]?.username || 'Employé';

        // Create notification
        await createNotification(
          'payment',
          "Paiement Effectué",
          `Le salaire de ${username} pour ${month.replace('_', '/')} a été payé${netSalary ? ` (${netSalary} DT)` : ''}.`,
          userId,
          context.userDone
        );

        invalidateCache();
        return true;
      } catch (error) {
        console.error('Error paying user:', error);
        throw new Error('Failed to mark user as paid');
      }
    },
    unpayUser: async (_: any, { month, userId }: { month: string, userId: string }, context: any) => {
      const tableName = `paiecurrent_${month}`;

      try {
        // Mark all records for this user in this month as NOT paid. A net typed by hand
        // (« Override Net à Payer ») stays; the net written by the payment itself is removed,
        // so the amount follows the calculation again.
        await pool.query(`ALTER TABLE public."${tableName}" ADD COLUMN IF NOT EXISTS net_frozen BOOLEAN DEFAULT FALSE`);
        await pool.query(
          `UPDATE public."${tableName}"
              SET paid = false,
                  salaire_net = CASE WHEN net_frozen THEN 0 ELSE salaire_net END,
                  net_frozen = FALSE
            WHERE user_id = $1`,
          [userId]
        );

        // Get username for notification
        const userRes = await pool.query('SELECT username FROM public.users WHERE id = $1', [userId]);
        const username = userRes.rows[0]?.username || 'Employé';

        // Create notification
        await createNotification(
          'payment',
          "Annulation Paiement",
          `Le paiement du salaire de ${username} pour ${month.replace('_', '/')} a été annulé par un administrateur.`,
          userId,
          context.userDone
        );

        invalidateCache();
        return true;
      } catch (error) {
        console.error('Error unpaying user:', error);
        throw new Error('Failed to unmark user as paid');
      }
    },
    blockPayrollFiche: async (_: any, { month, userId, block }: { month: string, userId: string, block: boolean }, context: any) => {
      const tableName = `paiecurrent_${month}`;
      try {
        await initializePayrollTable(month);
        await pool.query(`UPDATE public."${tableName}" SET block = $1 WHERE user_id = $2`, [block, userId]);

        const userRes = await pool.query('SELECT username FROM public.users WHERE id = $1', [userId]);
        const username = userRes.rows[0]?.username || 'Employé';
        await createNotification(
          'system',
          block ? "Fiche de présence verrouillée" : "Fiche de présence déverrouillée",
          `La fiche de présence de ${username} pour ${month.replace('_', '/')} a été ${block ? 'bloquée' : 'débloquée'} pour les managers par un administrateur.`,
          userId,
          context.userDone
        );

        invalidateCache();
        return true;
      } catch (error) {
        console.error('Error blocking payroll fiche:', error);
        throw new Error('Failed to update block state');
      }
    },
    updateNbMonth: async (_: any, { userId, nbmonth }: { userId: string, nbmonth: number }) => {
      try {
        await pool.query('UPDATE public.users SET nbmonth = $2 WHERE id = $1', [userId, nbmonth]);
        return true;
      } catch (e) {
        console.error("updateNbMonth error:", e);
        return false;
      }
    }
  },
  User: {
    cin_photo_front: async (parent: any) => {
      const idStr = String(parent.id || "");
      const userId = idStr.includes('-') ? idStr.split('-')[1] : idStr;
      if (!userId || isNaN(Number(userId))) return null;
      const res = await pool.query('SELECT cin_photo_front FROM public.cardcin WHERE user_id = $1', [userId]);
      return res.rows[0]?.cin_photo_front || null;
    },
    cin_photo_back: async (parent: any) => {
      const idStr = String(parent.id || "");
      const userId = idStr.includes('-') ? idStr.split('-')[1] : idStr;
      if (!userId || isNaN(Number(userId))) return null;
      const res = await pool.query('SELECT cin_photo_back FROM public.cardcin WHERE user_id = $1', [userId]);
      return res.rows[0]?.cin_photo_back || null;
    }
  }
};


// ---------------------------------------------------------------------------
// MODULE GATING: operations that belong to a paid module (lib/modules.ts) only
// run when that module is installed. Locked queries answer with an empty result
// so the base pages that just display those figures keep working; locked
// mutations are refused.
// ---------------------------------------------------------------------------
for (const [opName, moduleKeys] of Object.entries(OPERATION_MODULES)) {
  for (const kind of ['Query', 'Mutation'] as const) {
    const original = resolvers[kind]?.[opName];
    if (!original) continue;
    resolvers[kind][opName] = async (...args: any[]) => {
      if (await isAnyModuleActive(moduleKeys)) return original(...args);
      if (kind === 'Query') return [];
      const names = moduleKeys.map((k) => getModule(k)?.name || k).join(' / ');
      throw new GraphQLError(`Module non installé : ${names}. Contactez AxiomTech pour l'activer.`, { extensions: { code: 'MODULE_NOT_INSTALLED', modules: moduleKeys } });
    };
  }
}

// ---------------------------------------------------------------------------
// ACCESS CONTROL
// Every operation needs a signed-in account (server session cookie), except the
// two the sign-in screen needs. The attendance machine may call its own two
// operations with the MACHINE_API_KEY header instead of a session.
// ---------------------------------------------------------------------------
const requireGoodPassword = (p: any) => {
  const problem = passwordProblem(p);
  if (problem) throw new Error(problem);
};
const PUBLIC_OPERATIONS = new Set(["login", "getModules"]);
const MACHINE_OPERATIONS = new Set(["syncAttendance", "initPayrollMonth"]);
const ADMIN_ONLY = new Set([
  "createLoginAccount", "updateLoginAccount", "deleteLoginAccount", "blockLoginAccount", "updateUserPermissions",
  "installModuleFile", "removeModuleLicense", "deleteUser", "getLogins",
  "blockPayrollFiche", "updateNbMonth", "migratePayrollUpdatedColumn", "deleteOldNotifications",
]);
// What a simple "user" account may change (everything else is for admin and manager).
const USER_MUTATIONS = new Set([
  "changePassword", "markNotificationsAsRead", "markNotificationsListAsRead", "markNotificationAsRead",
  "syncAttendance", "initPayrollMonth",
]);
// ── A copy of the planning of each week (week_schedules) ──
// user_schedules only holds the CURRENT week. A copy per week lets a day of an older week be
// recalculated with the hours that were planned then, not with today's.
let weekKeptAt = 0, weekTableReady = false;
async function keepWeekSchedules(previousOnly: boolean) {
  if (!weekTableReady) {
    await pool.query(`CREATE TABLE IF NOT EXISTS public.week_schedules (
      week_start DATE NOT NULL, user_id INTEGER NOT NULL, schedule JSONB NOT NULL, kept_at TIMESTAMP DEFAULT NOW(),
      PRIMARY KEY (week_start, user_id))`);
    weekTableReady = true;
  }
  const now = getLogicalDate(new Date());
  const monday = new Date(now); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const thisWeek = formatDateLocal(monday) as string;
  if (previousOnly) {
    // Only when this week has no copy yet (first run of the week): what is in user_schedules is still last week's planning.
    const seen = await pool.query(`SELECT 1 FROM public.week_schedules WHERE week_start = $1::date LIMIT 1`, [thisWeek]);
    if (seen.rows.length) return;
    const first = await pool.query(`SELECT 1 FROM public.week_schedules LIMIT 1`);
    if (!first.rows.length) return; // very first run: nothing says the planning in place was last week's
    const last = new Date(monday); last.setDate(last.getDate() - 7);
    await pool.query(
      `INSERT INTO public.week_schedules (week_start, user_id, schedule)
       SELECT $1::date, s.user_id, to_jsonb(s) FROM public.user_schedules s
       ON CONFLICT (week_start, user_id) DO NOTHING`, [formatDateLocal(last)]);
    return;
  }
  if (Date.now() - weekKeptAt < 10 * 60 * 1000) return;
  weekKeptAt = Date.now();
  await pool.query(
    `INSERT INTO public.week_schedules (week_start, user_id, schedule)
     SELECT $1::date, s.user_id, to_jsonb(s) FROM public.user_schedules s
     ON CONFLICT (week_start, user_id) DO UPDATE SET schedule = EXCLUDED.schedule, kept_at = NOW()`, [thisWeek]);
}

const refuse = (message: string, code: string) => new GraphQLError(message, { extensions: { code } });

// ── What a manager / simple account may really do, checked here and not only by the screens ──
// Rights come from « Gestion Accès » (logins.permissions): a right is refused only when the admin
// switched it off; teams come from « Comptes & équipes » (logins.departments).
type Access = { perms: any; ids: Set<string> | null; seeSalary: boolean };
const loadAccess = async (context: any): Promise<Access> => {
  if (context._access) return context._access;
  const row = (await pool.query(`SELECT permissions, departments FROM public.logins WHERE username = $1`, [context.staff.username])).rows[0] || {};
  let perms: any = row.permissions;
  try { if (typeof perms === "string") perms = JSON.parse(perms); } catch { perms = null; }
  perms = perms && typeof perms === "object" ? perms : {};
  const list: string[] | null = context.staff.role === "manager" ? (row.departments || []) : (row.departments?.length ? row.departments : null);
  let ids: Set<string> | null = null;
  if (list) {
    const r = list.length ? await pool.query(`SELECT id FROM public.users WHERE "département" = ANY($1::text[])`, [list]) : { rows: [] as any[] };
    ids = new Set(r.rows.map((x: any) => String(x.id)));
  }
  const off = (c: string, k: string) => perms?.[c]?.[k] === false;
  const seeSalary = perms?.employees?.view_salary === true || !(off("sidebar", "payroll") && off("sidebar", "fiche_payroll") && off("sidebar", "finance"));
  context._access = { perms, ids, seeSalary };
  return context._access;
};
const RIGHTS: Record<string, [string, string][]> = {
  // refused when EVERY listed switch is off
  pardonLate: [["attendance", "pardon"]],
  addUser: [["employees", "add_employee"]],
  updateUser: [["sidebar", "employees"]], setDepartment: [["sidebar", "employees"]], toggleUserBlock: [["sidebar", "employees"]], uploadCinCard: [["sidebar", "employees"]],
  updateUserSchedule: [["sidebar", "calendar"], ["sidebar", "schedule"]],
  addDoublage: [["payroll", "action_doublage"]],
  updatePayrollRecord: [["sidebar", "payroll"], ["sidebar", "fiche_payroll"]],
  payUser: [["sidebar", "payroll"], ["sidebar", "fiche_payroll"]], unpayUser: [["sidebar", "payroll"], ["sidebar", "fiche_payroll"]],
  addAdvance: [["sidebar", "advances"]], updateAdvance: [["sidebar", "advances"]], updateAdvanceStatus: [["sidebar", "advances"]], deleteAdvance: [["sidebar", "advances"]],
};
// Data requests, with the pages that need them: refused when the admin switched ALL of those pages off.
const PAGES: Record<string, string[]> = {
  personnelStatus: ["dashboard", "attendance", "employees", "fiche_payroll", "advances", "finance", "notebook", "schedule"],
  userAttendanceHistory: ["dashboard", "attendance", "employees"],
  getUserSchedule: ["schedule", "calendar"], getAllSchedules: ["calendar", "payroll"],
  getUsers: ["payroll"], getDoublages: ["payroll"], getUser: ["fiche_payroll", "payroll"],
  getAdvances: ["dashboard", "payroll", "advances"],
  getRetards: ["dashboard", "attendance", "notebook"], getAbsents: ["dashboard", "attendance", "notebook"],
  getExtras: ["dashboard", "notebook", "payroll"],
  getPayroll: ["dashboard", "payroll", "fiche_payroll", "finance", "advances"],
  getPayrollLogs: ["dashboard"], getTopPerformers: ["attendance"], getCinCard: ["employees"],
};
// Actions that name a line by its number: the line's employee must be in the manager's teams.
const LINE_TABLE: Record<string, string> = {
  deleteAbsent: "absents", updateAbsent: "absents", deleteRetard: "retards", updateRetard: "retards",
  deleteAdvance: "avances", updateAdvance: "avances", updateAdvanceStatus: "avances",
  deleteExtra: "extras", updateExtra: "extras", deleteDoublage: "doublages", updateDoublage: "doublages",
};
// Operations whose « userId » is an employee (for the others it is the signed-in account).
const EMPLOYEE_ARG = new Set([
  "updateUserSchedule", "toggleUserBlock", "addAdvance", "addRetard", "addAbsent", "addExtra", "addDoublage", "uploadCinCard",
  "pardonLate", "payUser", "unpayUser", "userAttendanceHistory", "getUserSchedule", "getCinCard", "getUserPhoto", "getPayroll",
]);
const employeeOf = (o: any): string | undefined => {
  if (!o || typeof o !== "object") return undefined;
  const v = o.user_id ?? o.userId ?? o.user?.id ?? (("username" in o && ("departement" in o || "zktime_id" in o)) ? o.id : undefined);
  return v === undefined || v === null ? undefined : String(v);
};
const hideSalary = (o: any, depth = 0): any => {
  if (!o || typeof o !== "object" || depth > 4) return o;
  if (Array.isArray(o)) return o.map((x) => hideSalary(x, depth + 1));
  const out: any = { ...o };
  for (const k of Object.keys(out)) {
    if (k === "base_salary" || k === "salaire_net") out[k] = null;
    else if (out[k] && typeof out[k] === "object" && !(out[k] instanceof Date)) out[k] = hideSalary(out[k], depth + 1);
  }
  return out;
};

const guard = (kind: "Query" | "Mutation") => {
  const table = (resolvers as any)[kind] || {};
  for (const name of Object.keys(table)) {
    const original = table[name];
    table[name] = async (parent: any, args: any, context: any, info: any) => {
      // A month argument can end up in a table name: only « 2026_12 » / « 2026-12 », or the plain
      // label of the advances (« décembre 2026 »), is accepted — never a quote or any other sign.
      if (args && args.month !== undefined && args.month !== null && args.month !== "" && !/^(\d{4}[_-](0[1-9]|1[0-2])|[\p{L}]{3,12} \d{4})$/u.test(String(args.month))) throw refuse("Mois invalide.", "BAD_USER_INPUT");
      if (!PUBLIC_OPERATIONS.has(name)) {
        const machine = context.machine && MACHINE_OPERATIONS.has(name);
        if (!context.staff && !machine) throw refuse("Session expirée. Reconnectez-vous.", "UNAUTHENTICATED");
        if (context.staff) {
          const role = context.staff.role;
          if (ADMIN_ONLY.has(name) && role !== "admin") throw refuse("Action réservée à l'administrateur.", "FORBIDDEN");
          if (kind === "Mutation" && role !== "admin" && role !== "manager" && !USER_MUTATIONS.has(name)) throw refuse("Action non autorisée pour ce compte.", "FORBIDDEN");
          if (kind === "Mutation" && !context.sameOrigin) throw refuse("Requête refusée.", "FORBIDDEN");
        }
      }
      if (context.staff && context.staff.role !== "admin" && !PUBLIC_OPERATIONS.has(name)) {
        const access = await loadAccess(context);
        const off = (c: string, k: string) => access.perms?.[c]?.[k] === false;
        if (kind === "Mutation") {
          const need = RIGHTS[name];
          if (need && need.every(([c, k]) => off(c, k))) throw refuse("Ce compte n'a pas ce droit. Demandez-le à l'administrateur (Gestion Accès).", "FORBIDDEN");
          if (name === "addExtra" && off("payroll", "action_extra") && !/^prime/i.test(String(args?.motif || ""))) throw refuse("Ce compte n'a pas ce droit. Demandez-le à l'administrateur (Gestion Accès).", "FORBIDDEN");
        }
        if (kind === "Query" && PAGES[name] && PAGES[name].every((k) => off("sidebar", k))) throw refuse("Cette page n'est pas ouverte à ce compte.", "FORBIDDEN");
        if (access.ids && kind === "Mutation" && args?.id !== undefined && (LINE_TABLE[name] || name === "updatePayrollRecord")) {
          const table = LINE_TABLE[name] || `paiecurrent_${String(args.month)}`;
          const line = await pool.query(`SELECT user_id FROM public."${table}" WHERE id = $1`, [args.id]).catch(() => ({ rows: [] as any[] }));
          if (line.rows[0] && !access.ids.has(String(line.rows[0].user_id))) throw refuse("Cet employé ne fait pas partie de vos équipes.", "FORBIDDEN");
        }
        if (access.ids && name === "setDepartment" && (args?.userIds || []).some((x: any) => !access.ids!.has(String(x)))) throw refuse("Cet employé ne fait pas partie de vos équipes.", "FORBIDDEN");
        if (access.ids) {
          const target = EMPLOYEE_ARG.has(name) ? (args?.user_id ?? args?.userId) : name === "updateUser" ? args?.id : undefined;
          if (target !== undefined && target !== null && !access.ids.has(String(target))) {
            if (kind === "Mutation") throw refuse("Cet employé ne fait pas partie de vos équipes.", "FORBIDDEN");
            return name === "userAttendanceHistory" || name === "getPayroll" ? [] : null;
          }
        }
        let result = await original(parent, args, context, info);
        if (kind === "Query") {
          if (access.ids && Array.isArray(result)) result = result.filter((o: any) => { const e = employeeOf(o); return e === undefined || access.ids!.has(e); });
          if (!access.seeSalary) result = hideSalary(result);
        }
        return result;
      }
      return original(parent, args, context, info);
    };
  }
};
guard("Query");
guard("Mutation");

const server = new ApolloServer({
  typeDefs,
  resolvers,
  allowBatchedHttpRequests: true,
  // Never describe the API or show server internals to the outside.
  introspection: process.env.NODE_ENV !== "production",
  includeStacktraceInErrorResponses: false,
  formatError: (error) => {
    console.error("GraphQL Error:", error);
    return error;
  },
});

const handler = startServerAndCreateNextHandler<NextRequest>(server, {
  context: async (req) => {
    const staff = await currentStaff().catch(() => null);
    const key = process.env.MACHINE_API_KEY || "";
    const sent = req.headers.get("x-machine-key") || "";
    const machine = !!key && sent.length === key.length && timingSafeEqual(Buffer.from(sent), Buffer.from(key));
    // The name written in the journal comes from the session, never from the page.
    const internal = staff ? req.headers.get("x-user-done") === "Congés" : false;
    return {
      staff, machine, sameOrigin: sameOrigin(req), address: clientAddress(req),
      userDone: staff ? (internal ? "Congés" : staff.username) : machine ? "Machine ZKTeco" : "Système",
    };
  }
});

export async function GET(request: NextRequest) {
  return handler(request);
}

export async function POST(request: NextRequest) {
  return handler(request);
}
