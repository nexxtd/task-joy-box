import { pgTable, serial, integer, text, boolean, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  avatarUrl: text('avatar_url'),
  googleId: text('google_id').unique(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  twoFactorEnabled: boolean('two_factor_enabled').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
  subscriptionTier: text('subscription_tier').default('free'),
  subscriptionStatus: text('subscription_status').default('inactive'),
  subscriptionEndsAt: text('subscription_ends_at'),
  pausedPersonalTier: text('paused_personal_tier'),
  pausedPersonalStatus: text('paused_personal_status'),
  pausedPersonalRemainingMs: text('paused_personal_remaining_ms'),
  pausedPersonalAt: text('paused_personal_at'),
  location: text('location'),
  lastActiveAt: timestamp('last_active_at', { mode: 'string' }),
});

export const sessions = pgTable('sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  token: text('token').notNull().unique(),
  expiresAt: text('expires_at').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  token: text('token').notNull().unique(),
  expiresAt: text('expires_at').notNull(),
  used: boolean('used').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const emailVerificationTokens = pgTable('email_verification_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  token: text('token').notNull().unique(),
  expiresAt: text('expires_at').notNull(),
  used: boolean('used').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const pendingSignups = pgTable('pending_signups', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  passwordHash: text('password_hash').notNull(),
  token: text('token').notNull().unique(),
  expiresAt: text('expires_at').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const twoFactorTokens = pgTable('two_factor_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  code: text('code').notNull(),
  expiresAt: text('expires_at').notNull(),
  used: boolean('used').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const boards = pgTable('boards', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  name: text('name').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const columns = pgTable('columns', {
  id: serial('id').primaryKey(),
  boardId: integer('board_id').references(() => boards.id).notNull(),
  title: text('title').notNull(),
  order: integer('order').notNull(),
  color: text('color').default('hsl(var(--muted-foreground))'),
  icon: text('icon'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const tasks = pgTable('tasks', {
  id: serial('id').primaryKey(),
  boardId: integer('board_id').references(() => boards.id).notNull(),
  columnId: integer('column_id').references(() => columns.id).notNull(),
  title: text('title').notNull(),
  description: text('description'),
  priority: text('priority').default('none'),
  dueDate: text('due_date'),
  dueTime: text('due_time'),
  startDate: text('start_date'),
  startTime: text('start_time'),
  duration: integer('duration'),
  sessionsNeeded: integer('sessions_needed').default(1),
  completed: boolean('completed').default(false),
  completedAt: text('completed_at'),
  assignedToUserId: integer('assigned_to_user_id'),
  assignedToUserName: text('assigned_to_user_name'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
  order: integer('order').notNull(),
  recurrencePattern: text('recurrence_pattern'),
  nextOccurrence: text('next_occurrence'),
});

export const boardSnapshots = pgTable('board_snapshots', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  snapshot: text('snapshot').notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const noteSnapshots = pgTable('note_snapshots', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  snapshot: text('snapshot').notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const goalSnapshots = pgTable('goal_snapshots', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  snapshot: text('snapshot').notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const habitSnapshots = pgTable('habit_snapshots', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  snapshot: text('snapshot').notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const labels = pgTable('labels', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').references(() => tasks.id).notNull(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const checklists = pgTable('checklists', {
  id: serial('id').primaryKey(),
  taskId: integer('task_id').references(() => tasks.id).notNull(),
  title: text('title').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const checklistItems = pgTable('checklist_items', {
  id: serial('id').primaryKey(),
  checklistId: integer('checklist_id').references(() => checklists.id, { onDelete: 'cascade' }).notNull(),
  text: text('text').notNull(),
  completed: boolean('completed').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const aiRequests = pgTable('ai_requests', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  prompt: text('prompt').notNull(),
  response: text('response').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const googleCalendarTokens = pgTable('google_calendar_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull().unique(),
  accessToken: text('access_token').notNull(),
  refreshToken: text('refresh_token'),
  expiresAt: text('expires_at'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const connectedAccounts = pgTable('connected_accounts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  provider: text('provider').notNull(),
  accountName: text('account_name'),
  accountEmail: text('account_email'),
  accessToken: text('access_token').notNull(),
  metadata: text('metadata').default('{}'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const workspaces = pgTable('workspaces', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  ownerId: integer('owner_id').references(() => users.id).notNull(),
  inviteCode: text('invite_code').notNull().unique(),
  type: text('type').default('family'),
  maxGroups: integer('max_groups').notNull().default(1),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
  seatTier: text('seat_tier'),
  seatCount: integer('seat_count').notNull().default(1),
  billingStatus: text('billing_status').notNull().default('free'),
  paypalSubscriptionId: text('paypal_subscription_id'),
  paypalCustomerId: text('paypal_customer_id'),
});

export const workspaceMembers = pgTable('workspace_members', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').references(() => workspaces.id).notNull(),
  userId: integer('user_id').references(() => users.id).notNull(),
  role: text('role').notNull().default('member'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const groups = pgTable('groups', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  workspaceId: integer('workspace_id').references(() => workspaces.id).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const groupMembers = pgTable('group_members', {
  id: serial('id').primaryKey(),
  groupId: integer('group_id').references(() => groups.id).notNull(),
  userId: integer('user_id').references(() => users.id).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const sharedTasks = pgTable('shared_tasks', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').references(() => workspaces.id).notNull(),
  title: text('title').notNull(),
  description: text('description'),
  assignedToUserId: integer('assigned_to_user_id').references(() => users.id),
  assignedToGroupId: integer('group_id').references(() => groups.id),
  createdByUserId: integer('created_by_user_id').references(() => users.id).notNull(),
  priority: text('priority').default('none'),
  dueDate: text('due_date'),
  status: text('status').default('pending'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const chatMessages = pgTable('chat_messages', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').references(() => workspaces.id).notNull(),
  groupId: integer('group_id').references(() => groups.id),
  userId: integer('user_id').references(() => users.id).notNull(),
  message: text('message').notNull(),
  messageType: text('message_type').default('text'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const organizations = pgTable('organizations', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  ownerId: integer('owner_id').references(() => users.id).notNull(),
  maxSeats: integer('max_seats').notNull().default(1),
  currentSeats: integer('current_seats').notNull().default(1),
  tier: text('tier').notNull().default('premium'),
  status: text('status').notNull().default('pending'),
  joinCode: text('join_code'),
  // JSON blob of org admin settings (group-admin permissions etc.), see server/lib/orgAccess.ts
  settings: text('settings').default('{}'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const organizationMembers = pgTable('organization_members', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id').references(() => organizations.id).notNull(),
  userId: integer('user_id').references(() => users.id).notNull(),
  role: text('role').notNull().default('member'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const organizationGroups = pgTable('organization_groups', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id').references(() => organizations.id).notNull(),
  parentId: integer('parent_id'),
  name: text('name').notNull(),
  color: text('color').default('#3b82f6').notNull(),
  icon: text('icon').default('Folder').notNull(),
  joinCode: text('join_code').notNull(),
  codeExpiresAt: timestamp('code_expires_at', { mode: 'string' }),
  codeMaxUses: integer('code_max_uses'),
  codeUses: integer('code_uses').default(0).notNull(),
  codeActive: boolean('code_active').default(true).notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const organizationGroupMembers = pgTable('organization_group_members', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id').references(() => organizations.id).notNull(),
  groupId: integer('group_id').references(() => organizationGroups.id).notNull(),
  subGroupId: integer('sub_group_id'),
  userId: integer('user_id').references(() => users.id).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

// Admins scoped to a single group or sub-group (groupId may point at either).
export const organizationGroupAdmins = pgTable('organization_group_admins', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id').references(() => organizations.id).notNull(),
  groupId: integer('group_id').references(() => organizationGroups.id).notNull(),
  userId: integer('user_id').references(() => users.id).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

// Private notes admins leave about an organization member.
export const organizationMemberNotes = pgTable('organization_member_notes', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id').references(() => organizations.id).notNull(),
  targetUserId: integer('target_user_id').references(() => users.id).notNull(),
  authorId: integer('author_id').references(() => users.id).notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const projectMemberNotes = pgTable('project_member_notes', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').references(() => projects.id).notNull(),
  targetUserId: integer('target_user_id').references(() => users.id).notNull(),
  authorId: integer('author_id').references(() => users.id).notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const notes = pgTable('notes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  color: text('color').notNull(),
  pinned: boolean('pinned').default(false).notNull(),
  checklists: text('checklists').default('[]'),
  subtasks: text('subtasks').default('[]'),
  status: text('status').default('to_do'),
  projectId: integer('project_id').references(() => projects.id),
  columnId: integer('column_id'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

// Shared tags table — unified across notes, goals, habits, tasks
export const tags = pgTable('tags', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const noteTagAssignments = pgTable('note_tag_assignments', {
  id: serial('id').primaryKey(),
  noteId: integer('note_id').references(() => notes.id, { onDelete: 'cascade' }).notNull(),
  tagId: integer('tag_id').references(() => tags.id, { onDelete: 'cascade' }).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').default(''),
  color: text('color').default('#3b82f6').notNull(),
  ownerId: integer('owner_id').references(() => users.id).notNull(),
  inviteCode: text('invite_code').notNull().unique(),
  archived: boolean('archived').default(false).notNull(),
  completed: boolean('completed').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const projectMembers = pgTable('project_members', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').references(() => projects.id).notNull(),
  userId: integer('user_id').references(() => users.id).notNull(),
  role: text('role').notNull().default('member'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const projectJoinRequests = pgTable('project_join_requests', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  status: text('status').notNull().default('pending'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const goals = pgTable('goals', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  progress: integer('progress').default(0).notNull(),
  target: integer('target').notNull(),
  unit: text('unit').notNull(),
  color: text('color').default('hsl(var(--primary))').notNull(),
  category: text('category').default('Personal'),
  timeframe: text('timeframe').default('1month'),
  subGoals: text('sub_goals').default('[]'),
  checklists: text('checklists').default('[]'),
  subtasks: text('subtasks').default('[]'),
  status: text('status').default('to_do'),
  completed: boolean('completed').default(false),
  completedAt: text('completed_at'),
  projectId: integer('project_id').references(() => projects.id),
  columnId: integer('column_id'),
  pinned: boolean('pinned').default(false).notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const goalTagAssignments = pgTable('goal_tag_assignments', {
  id: serial('id').primaryKey(),
  goalId: integer('goal_id').references(() => goals.id, { onDelete: 'cascade' }).notNull(),
  tagId: integer('tag_id').references(() => tags.id, { onDelete: 'cascade' }).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const habits = pgTable('habits', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  title: text('title').notNull(),
  category: text('category').default('Personal').notNull(),
  color: text('color').default('primary').notNull(),
  pinned: boolean('pinned').default(false).notNull(),
  streak: integer('streak').default(0).notNull(),
  completedDays: text('completed_days').default('[]').notNull(), // JSON array of ISO dates
  checklists: text('checklists').default('[]'),
  subtasks: text('subtasks').default('[]'),
  status: text('status').default('to_do'),
  dailyTarget: integer('daily_target').default(1), // units per period
  dailyLogs: text('daily_logs').default('{}'), // JSON map of date -> completed units
  targetPeriod: text('target_period').default('daily'), // 'daily', 'weekly', 'monthly'
  dailyTime: integer('daily_time'), // minutes per day required
  durationDays: integer('duration_days'), // e.g. 30, 60, 90 days
  displayOrder: integer('display_order').default(0),
  projectId: integer('project_id').references(() => projects.id),
  columnId: integer('column_id'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const habitTagAssignments = pgTable('habit_tag_assignments', {
  id: serial('id').primaryKey(),
  habitId: integer('habit_id').references(() => habits.id, { onDelete: 'cascade' }).notNull(),
  tagId: integer('tag_id').references(() => tags.id, { onDelete: 'cascade' }).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const taskTagAssignments = pgTable('task_tag_assignments', {
  id: serial('id').primaryKey(),
  taskId: text('task_id').notNull(),
  tagId: integer('tag_id').references(() => tags.id, { onDelete: 'cascade' }).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const activityLogs = pgTable('activity_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  entityType: text('entity_type').notNull(), // 'habit', 'note', 'goal', 'task'
  entityId: integer('entity_id').notNull(),
  action: text('action').notNull(), // 'created', 'updated', 'completed', 'deleted'
  details: text('details'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const userSettings = pgTable('user_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull().unique(),
  theme: text('theme').default('system'),
  fontFamily: text('font_family').default('Inter'),
  fontSize: text('font_size').default('medium'),
  location: text('location').default('United States'),
  accentColor: text('accent_color').default('#000000'),
  accentHsl: text('accent_hsl').default('0 0% 0%'),
  language: text('language').default('English'),
  dashboardShortcut: text('dashboard_shortcut').default('/projects'),
  tutorialCompleted: boolean('tutorial_completed').default(false),
  normalAlerts: boolean('normal_alerts').default(true),
  smartAlerts: boolean('smart_alerts').default(true),
  emailNotifs: boolean('email_notifs').default(true),
  weeklyAiSummary: boolean('weekly_ai_summary').default(true),
  autoSortTasks: boolean('autoSortTasks').default(false),
  doNotDisturbEnabled: boolean('do_not_disturb_enabled').default(false),
  doNotDisturbStart: text('do_not_disturb_start').default('22:00'),
  doNotDisturbEnd: text('do_not_disturb_end').default('07:00'),
  upcomingTaskReminders: boolean('upcoming_task_reminders').default(true),
  dueTimeWarningEnabled: boolean('due_time_warning_enabled').default(true),
  overdueTaskAlertsEnabled: boolean('overdue_task_alerts_enabled').default(true),
  dailySummaryEnabled: boolean('daily_summary_enabled').default(true),
  habitRemindersEnabled: boolean('habit_reminders_enabled').default(true),
  goalDeadlineAlertsEnabled: boolean('goal_deadline_alerts_enabled').default(true),
  notificationSoundEnabled: boolean('notification_sound_enabled').default(true),
  energyMorning: text('energy_morning').default('medium'),
  energyAfternoon: text('energy_afternoon').default('high'),
  energyEvening: text('energy_evening').default('low'),
  energyTrackerEnabled: boolean('energy_tracker_enabled').default(true),
  reduceMotion: boolean('reduce_motion').default(false),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const notificationHistory = pgTable('notification_history', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const energyLogs = pgTable('energy_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  date: text('date').notNull(), // Format: YYYY-MM-DD
  timeSlot: text('time_slot').notNull(), // 'morning', 'midday', 'afternoon'
  energyLevel: text('energy_level').notNull(), // 'low', 'medium', 'high'
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const taskAttachments = pgTable('task_attachments', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id),
  taskId: text('task_id').notNull(),
  fileName: text('file_name').notNull(),
  fileType: text('file_type').notNull(),
  fileSize: integer('file_size').notNull(),
  fileUrl: text('file_url').notNull(),
  // Persistent copy of the file bytes (base64). Disk storage in uploads/ is
  // ephemeral on Render/Vercel (wiped on restart), which made images turn
  // white after refresh. file_data in Postgres survives restarts.
  fileData: text('file_data'),
  archived: boolean('archived').default(false).notNull(),
  archivedAt: text('archived_at'),
  archiveWarningSent: boolean('archive_warning_sent').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const projectChatMessages = pgTable('project_chat_messages', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  message: text('message').notNull(),
  // Optional file/image shared in the conversation. Bytes live in
  // attachment_data (base64) because uploads/ is ephemeral on Render/Vercel,
  // which turned shared images white after a refresh.
  attachmentName: text('attachment_name'),
  attachmentType: text('attachment_type'),
  attachmentSize: integer('attachment_size'),
  attachmentData: text('attachment_data'),
  // Optional task/note this message refers to. linked_title/linked_column are
  // denormalised so the bubble still renders a label after the item is gone.
  linkedType: text('linked_type'),
  linkedId: text('linked_id'),
  linkedTitle: text('linked_title'),
  linkedColumn: text('linked_column'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const couponGroups = pgTable('coupon_groups', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').default('hsl(var(--muted-foreground))').notNull(),
  icon: text('icon'),
  sortOrder: integer('sort_order').default(0).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  discountType: text('discount_type').notNull(),
  discountValue: integer('discount_value').notNull(),
  maxUses: integer('max_uses'),
  usedCount: integer('used_count').default(0).notNull(),
  restrictedToEmail: text('restricted_to_email'),
  restrictedToPlan: text('restricted_to_plan'),
  startDate: text('start_date'),
  expiresAt: text('expires_at'),
  oneTimePerUser: boolean('one_time_per_user').default(false).notNull(),
  active: boolean('active').default(true).notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  groupId: integer('group_id').references(() => couponGroups.id),
  duration: text('duration').default('once'),
  durationMonths: integer('duration_months'),
  allowedPlans: text('allowed_plans'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const couponRedemptions = pgTable('coupon_redemptions', {
  id: serial('id').primaryKey(),
  couponId: integer('coupon_id').references(() => coupons.id).notNull(),
  userId: integer('user_id').references(() => users.id).notNull(),
  deviceId: text('device_id'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const systemSettings = pgTable('system_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: text('value').notNull(),
  description: text('description'),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const transactions = pgTable('transactions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  amount: integer('amount').notNull(),
  currency: text('currency').default('USD').notNull(),
  status: text('status').notNull(),
  provider: text('provider').notNull(),
  providerTransactionId: text('provider_transaction_id').notNull().unique(),
  couponId: integer('coupon_id').references(() => coupons.id),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

// PayPal order intent — binds a created PayPal order to the exact plan/seats the
// user paid for, so checkout return URLs can't be tampered with to upgrade tiers.
export const pendingPayments = pgTable('pending_payments', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  orderId: text('order_id').notNull().unique(),
  tier: text('tier').notNull(),
  planType: text('plan_type'),
  seats: integer('seats'),
  orgId: integer('org_id'),
  couponId: integer('coupon_id'),
  amountCents: integer('amount_cents').notNull(),
  currency: text('currency'),
  meta: text('meta'),
  status: text('status').default('pending').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

// New table for whiteboards
export const whiteboards = pgTable('whiteboards', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  name: text('name').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

// New table for whiteboard items
export const whiteboardItems = pgTable('whiteboard_items', {
  id: serial('id').primaryKey(),
  whiteboardId: integer('whiteboard_id').references(() => whiteboards.id).notNull(),
  type: text('type').notNull(), // 'sticky-note', 'text', 'document', 'image', 'shape', 'task', 'mindmap', 'file'
  x: integer('x').notNull(),
  y: integer('y').notNull(),
  width: integer('width').default(200),
  height: integer('height').default(150),
  content: text('content'), // For text content
  color: text('color'), // For color properties
  title: text('title'), // For titles
  tasks: text('tasks'), // JSON string for task lists
  imageUrl: text('image_url'), // For image URLs
  fileUrl: text('file_url'), // For file URLs
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

// New table for whiteboard connections
export const whiteboardConnections = pgTable('whiteboard_connections', {
  id: serial('id').primaryKey(),
  whiteboardId: integer('whiteboard_id').references(() => whiteboards.id).notNull(),
  sourceItemId: integer('source_item_id').references(() => whiteboardItems.id).notNull(),
  targetItemId: integer('target_item_id').references(() => whiteboardItems.id).notNull(),
  connectionType: text('connection_type').default('curved'), // 'straight', 'curved', 'elbow', 'dotted'
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const deepFocusSessions = pgTable('deep_focus_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  taskId: text('task_id'),
  taskName: text('task_name').notNull(),
  durationMinutes: integer('duration_minutes').notNull(),
  completed: boolean('completed').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const dashboardWidgetUsage = pgTable('dashboard_widget_usage', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  widgetType: text('widget_type').notNull(),
  count: integer('count').default(0).notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

/** Saved widget grid layouts (Dashboard, Insights, ...) so they follow the user across devices. */
export const userWidgetLayouts = pgTable('user_widget_layouts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  layoutKey: text('layout_key').notNull(),
  layoutJson: text('layout_json').notNull(),
  customized: boolean('customized').default(false).notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const dashboardUsageEvents = pgTable('dashboard_usage_events', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  widgetType: text('widget_type').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const supportTickets = pgTable('support_tickets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  type: text('type').notNull(),
  subject: text('subject').notNull(),
  status: text('status').default('open').notNull(),
  staffReplied: boolean('staff_replied').default(false).notNull(),
  closedAt: text('closed_at'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const ticketMessages = pgTable('ticket_messages', {
  id: serial('id').primaryKey(),
  ticketId: integer('ticket_id').references(() => supportTickets.id).notNull(),
  senderId: integer('sender_id').references(() => users.id).notNull(),
  senderType: text('sender_type').notNull(),
  message: text('message').notNull(),
  readByUser: boolean('read_by_user').default(false).notNull(),
  readByStaff: boolean('read_by_staff').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  attachmentUrl: text('attachment_url'),
  attachmentName: text('attachment_name'),
  attachmentType: text('attachment_type'),
  attachmentSize: integer('attachment_size'),
});

export const pendingUserChanges = pgTable('pending_user_changes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  adminId: integer('admin_id').references(() => users.id),
  changeType: text('change_type').notNull(),
  payload: text('payload').notNull(),
  status: text('status').notNull().default('pending'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { mode: 'string' }).notNull(),
  resolvedAt: timestamp('resolved_at', { mode: 'string' }),
});

export const userNotifications = pgTable('user_notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  type: text('type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  data: text('data'),
  read: boolean('read').notNull().default(false),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

// Types exported via any to avoid inference issues on Render
export type InsertUser = any;
export type UpdateUser = any;
export type InsertWorkspace = any;
export type UpdateWorkspace = any;
export type InsertWorkspaceMember = any;
export type InsertOrganization = any;
export type UpdateOrganization = any;
export type InsertOrganizationMember = any;
export type InsertChatMessage = any;
export const milestones = pgTable('milestones', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').references(() => projects.id).notNull(),
  name: text('name').notNull(),
  date: text('date').notNull(),
  description: text('description'),
  completed: boolean('completed').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const taskTemplates = pgTable('task_templates', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  name: text('name').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  priority: text('priority').default('medium'),
  duration: integer('duration'),
  startDate: text('start_date'),
  startTime: text('start_time'),
  dueDate: text('due_date'),
  dueTime: text('due_time'),
  projectId: integer('project_id'),
  columnId: text('column_id'),
  labels: text('labels').default('[]'),
  subtasks: text('subtasks').default('[]'),
  checklists: text('checklists').default('[]'),
  images: text('images').default('[]'),
  attachments: text('attachments').default('[]'),
  templateTags: text('template_tags').default('[]'),
  isPublic: boolean('is_public').default(false).notNull(),
  shareCode: text('share_code'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const noteTemplates = pgTable('note_templates', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  name: text('name').notNull(),
  title: text('title').notNull(),
  content: text('content'),
  description: text('description'),
  color: text('color').notNull(),
  priority: text('priority').default('medium'),
  duration: integer('duration'),
  startDate: text('start_date'),
  startTime: text('start_time'),
  dueDate: text('due_date'),
  dueTime: text('due_time'),
  projectId: integer('project_id'),
  columnId: text('column_id'),
  tags: text('tags').default('[]'),
  labels: text('labels').default('[]'),
  subtasks: text('subtasks').default('[]'),
  checklists: text('checklists').default('[]'),
  images: text('images').default('[]'),
  attachments: text('attachments').default('[]'),
  templateTags: text('template_tags').default('[]'),
  isPublic: boolean('is_public').default(false).notNull(),
  shareCode: text('share_code'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const goalTemplates = pgTable('goal_templates', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  name: text('name').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  priority: text('priority').default('medium'),
  duration: integer('duration'),
  startDate: text('start_date'),
  startTime: text('start_time'),
  dueDate: text('due_date'),
  dueTime: text('due_time'),
  projectId: integer('project_id'),
  columnId: text('column_id'),
  labels: text('labels').default('[]'),
  subtasks: text('subtasks').default('[]'),
  checklists: text('checklists').default('[]'),
  images: text('images').default('[]'),
  attachments: text('attachments').default('[]'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const habitTemplates = pgTable('habit_templates', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  name: text('name').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  priority: text('priority').default('medium'),
  duration: integer('duration'),
  startDate: text('start_date'),
  startTime: text('start_time'),
  dueDate: text('due_date'),
  dueTime: text('due_time'),
  projectId: integer('project_id'),
  columnId: text('column_id'),
  labels: text('labels').default('[]'),
  subtasks: text('subtasks').default('[]'),
  checklists: text('checklists').default('[]'),
  images: text('images').default('[]'),
  attachments: text('attachments').default('[]'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export type InsertGoal = any;
export type InsertHabit = any;
export type UpdateUserSettings = any;

// --- DOCUMENTS (Document Editor) ---
export const documents = pgTable('documents', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  taskId: text('task_id'),
  taskTitle: text('task_title'),
  title: text('title').notNull(),
  content: text('content').default('').notNull(),
  fileName: text('file_name').notNull(),
  fileType: text('file_type').notNull(),
  fileSize: integer('file_size').notNull(),
  fileUrl: text('file_url').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

// --- EMAIL BROADCASTS (admin bulk email history) ---
export const emailBroadcasts = pgTable('email_broadcasts', {
  id: serial('id').primaryKey(),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  audienceFilter: text('audience_filter'),
  recipientCount: integer('recipient_count').default(0).notNull(),
  sentCount: integer('sent_count').default(0).notNull(),
  failedCount: integer('failed_count').default(0).notNull(),
  createdBy: integer('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});


// ── Pricing / billing (personal plans) ────────────────────────────────────────
// One row per user: the personal plan they're on, its billing period, the price
// they pay (in the currency they paid in) and any code discount that carries on.
export const billingSubscriptions = pgTable('billing_subscriptions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull().unique(),
  tier: text('tier').default('free').notNull(),
  period: text('period').default('monthly').notNull(),
  currency: text('currency').default('USD').notNull(),
  priceMinor: integer('price_minor').default(0).notNull(),
  status: text('status').default('active').notNull(),
  currentPeriodStart: text('current_period_start'),
  currentPeriodEnd: text('current_period_end'),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').default(false).notNull(),
  pendingTier: text('pending_tier'),
  pendingPeriod: text('pending_period'),
  discountKind: text('discount_kind'),
  discountLabel: text('discount_label'),
  discountPct: integer('discount_pct'),
  discountAmountUsd: text('discount_amount_usd'),
  discountCouponId: integer('discount_coupon_id'),
  discountMonthsLeft: integer('discount_months_left'),
  discountForever: boolean('discount_forever').default(false).notNull(),
  firstPurchaseAt: text('first_purchase_at'),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

// Receipts / payment history shown in Settings > Billing.
export const billingReceipts = pgTable('billing_receipts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  number: text('number').notNull().unique(),
  description: text('description').notNull(),
  tier: text('tier').notNull(),
  period: text('period').notNull(),
  currency: text('currency').default('USD').notNull(),
  subtotalMinor: integer('subtotal_minor').default(0).notNull(),
  discountMinor: integer('discount_minor').default(0).notNull(),
  creditMinor: integer('credit_minor').default(0).notNull(),
  amountMinor: integer('amount_minor').default(0).notNull(),
  codeLabel: text('code_label'),
  provider: text('provider').default('paypal').notNull(),
  providerTransactionId: text('provider_transaction_id'),
  status: text('status').default('paid').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

// Exchange rates (units per 1 USD), refreshed monthly or by an admin.
// overrides: JSON {"premium:monthly": 4.99, ...} — manual converted prices.
export const fxRates = pgTable('fx_rates', {
  currency: text('currency').primaryKey(),
  rate: text('rate').notNull(),
  enabled: boolean('enabled').default(true).notNull(),
  overrides: text('overrides'),
  source: text('source'),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});


// --- REFERRALS + CREATOR PROGRAM (tables created in server/init-db.ts) ---
import { numeric as pgNumeric } from 'drizzle-orm/pg-core';

export const referralCodes = pgTable('referral_codes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
  code: text('code').notNull().unique(),
  kind: text('kind').default('user').notNull(),
  status: text('status').default('active').notNull(),
  reserved: boolean('reserved').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  retiredAt: timestamp('retired_at', { mode: 'string' }),
});

export const referralProfiles = pgTable('referral_profiles', {
  userId: integer('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  credits: integer('credits').default(0).notNull(),
  showName: boolean('show_name').default(false).notNull(),
  leaderboardHidden: boolean('leaderboard_hidden').default(false).notNull(),
  notifPrefs: text('notif_prefs').default('{}').notNull(),
  deviceId: text('device_id'),
  creatorStatus: text('creator_status'),
  creatorMonths: integer('creator_months'),
  creatorCutPct: pgNumeric('creator_cut_pct'),
  rewardEndsAt: text('reward_ends_at'),
  rewardTier: text('reward_tier'),
  rewardBankDays: integer('reward_bank_days').default(0).notNull(),
  rewardWarned7d: boolean('reward_warned_7d').default(false).notNull(),
  rewardWarned1d: boolean('reward_warned_1d').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const referrals = pgTable('referrals', {
  id: serial('id').primaryKey(),
  referrerUserId: integer('referrer_user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  referredUserId: integer('referred_user_id').references(() => users.id, { onDelete: 'cascade' }).notNull().unique(),
  code: text('code').notNull(),
  codeKind: text('code_kind').default('user').notNull(),
  status: text('status').default('joined').notNull(),
  blockReason: text('block_reason'),
  discountPct: integer('discount_pct').default(0).notNull(),
  discountUsed: boolean('discount_used').default(false).notNull(),
  deviceId: text('device_id'),
  firstPaymentAt: timestamp('first_payment_at', { mode: 'string' }),
  firstPaymentId: text('first_payment_id'),
  creditsAwarded: integer('credits_awarded').default(0).notNull(),
  creatorMonths: integer('creator_months'),
  creatorCutPct: pgNumeric('creator_cut_pct'),
  adminOverride: boolean('admin_override').default(false).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});

export const referralCreditLedger = pgTable('referral_credit_ledger', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  delta: integer('delta').notNull(),
  kind: text('kind').notNull(),
  description: text('description').notNull(),
  referralId: integer('referral_id'),
  rewardId: integer('reward_id'),
  paymentId: text('payment_id'),
  actorUserId: integer('actor_user_id'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const referralRewards = pgTable('referral_rewards', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  tier: text('tier').notNull(),
  days: integer('days').notNull(),
  cost: integer('cost').notNull(),
  active: boolean('active').default(true).notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const creatorApplications = pgTable('creator_applications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  platforms: text('platforms').notNull(),
  contentLink: text('content_link').notNull(),
  agreedTerms: boolean('agreed_terms').default(false).notNull(),
  status: text('status').default('pending').notNull(),
  adminNote: text('admin_note'),
  decidedBy: integer('decided_by'),
  decidedAt: timestamp('decided_at', { mode: 'string' }),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
  /** JSON: the in-depth application answers (channels, niche, content plan, ...). */
  answers: text('answers'),
  /** Support ticket an admin opened with the applicant ("Start conversation"). */
  ticketId: integer('ticket_id'),
});

/** Automatic referral milestone rewards already granted (one row per user + threshold). */
export const referralMilestones = pgTable('referral_milestones', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  threshold: integer('threshold').notNull(),
  name: text('name').notNull(),
  credits: integer('credits').default(0).notNull(),
  tier: text('tier'),
  days: integer('days').default(0).notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const creatorEarnings = pgTable('creator_earnings', {
  id: serial('id').primaryKey(),
  creatorUserId: integer('creator_user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  referralId: integer('referral_id'),
  referredUserId: integer('referred_user_id'),
  paymentId: text('payment_id').notNull(),
  kind: text('kind').default('earning').notNull(),
  amountPaidUsd: pgNumeric('amount_paid_usd').default('0').notNull(),
  earningUsd: pgNumeric('earning_usd').default('0').notNull(),
  status: text('status').default('held').notNull(),
  availableAt: timestamp('available_at', { mode: 'string' }).notNull(),
  readyNotified: boolean('ready_notified').default(false).notNull(),
  payoutId: integer('payout_id'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const creatorPayouts = pgTable('creator_payouts', {
  id: serial('id').primaryKey(),
  creatorUserId: integer('creator_user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  amountUsd: pgNumeric('amount_usd').notNull(),
  note: text('note'),
  createdBy: integer('created_by'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const referralClicks = pgTable('referral_clicks', {
  id: serial('id').primaryKey(),
  code: text('code').notNull(),
  ownerUserId: integer('owner_user_id'),
  deviceId: text('device_id'),
  ipHash: text('ip_hash'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const referralDevices = pgTable('referral_devices', {
  deviceId: text('device_id').primaryKey(),
  accountUserId: integer('account_user_id'),
  referredUserId: integer('referred_user_id'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const referralSignupIntents = pgTable('referral_signup_intents', {
  email: text('email').primaryKey(),
  code: text('code'),
  deviceId: text('device_id'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const referralAuditLog = pgTable('referral_audit_log', {
  id: serial('id').primaryKey(),
  actorUserId: integer('actor_user_id'),
  action: text('action').notNull(),
  targetUserId: integer('target_user_id'),
  amount: text('amount'),
  details: text('details'),
  createdAt: timestamp('created_at', { mode: 'string' }).defaultNow().notNull(),
});

export const creatorKitFiles = pgTable('creator_kit_files', {
  id: serial('id').primaryKey(),
  category: text('category').notNull(),
  name: text('name').notNull(),
  fileName: text('file_name').notNull(),
  fileType: text('file_type').notNull(),
  fileSize: integer('file_size').notNull(),
  fileData: text('file_data').notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).defaultNow().notNull(),
});
