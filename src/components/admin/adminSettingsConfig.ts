// Admin "system settings" catalogue: every server-enforced setting the admin
// dashboard can edit, grouped by purpose. Pure data, no React, so it can be
// shared by the settings sections without re-creating objects on render.
// Groups have no icons on purpose: each card is just a title, a purpose line
// and its rows, with on/off settings shown as PillSwitch toggles.
import { SETTINGS_KEYS, SETTINGS_DEFAULTS, planLimitKey, type SettingsKey } from '../../../shared/settingsKeys';

export interface SystemSetting {
  key: string;
  label: string;
  description: string;
  type: 'boolean' | 'select' | 'currency' | 'number' | 'text' | 'password';
  options?: { value: string; label: string }[];
  defaultValue: string;
  suffix?: string;
  allowEmpty?: boolean;
}

export interface SystemSettingGroup {
  id: string;
  label: string;
  description: string;
  rows: SystemSetting[];
}

// Dependent rows only show when their parent toggle is on.
const ANNOUNCEMENT_CHILD_KEYS = new Set(['announcement_banner_message', 'announcement_banner_tone', 'announcement_banner_link']);
export function isSettingRowHidden(key: string, values: Record<string, string>): boolean {
  if (ANNOUNCEMENT_CHILD_KEYS.has(key)) return (values['announcement_banner'] ?? 'false') !== 'true';
  if (key === 'maintenance_message') return (values['maintenance_mode'] ?? 'false') !== 'true';
  return false;
}

const TIER_GATE_OPTIONS = [
  { value: 'free', label: 'Free (All users)' },
  { value: 'premium', label: 'Premium & Pro' },
  { value: 'pro', label: 'Pro only' },
];

const SETTINGS_GROUPS: SystemSettingGroup[] = [
  {
    id: 'platform-access',
    label: 'Platform & access',
    description: 'Controls who can reach the app, create accounts, and default locale.',
    rows: [
      { key: 'maintenance_mode', label: 'Maintenance mode', description: 'Show a maintenance notice to all non-admin users across the app.', type: 'boolean', defaultValue: 'false' },
      { key: 'maintenance_message', label: 'Maintenance banner message', description: 'Message displayed when maintenance mode is active.', type: 'text', defaultValue: 'We are currently performing scheduled maintenance. Please check back shortly.', allowEmpty: true },
      { key: 'signup_open', label: 'Registrations open', description: 'Allow new users to create accounts.', type: 'boolean', defaultValue: 'true' },
      { key: 'signup_allowed_domains', label: 'Allowed sign-up email domains', description: 'Comma-separated list (e.g. acme.com, acme.io). Leave empty to allow any email address.', type: 'text', defaultValue: '', allowEmpty: true },
      { key: 'require_email_verification', label: 'Require email verification', description: 'Require new users to verify their email before accessing workspaces.', type: 'boolean', defaultValue: 'false' },
      {
        key: 'default_language',
        label: 'Default interface language',
        description: 'Language assigned automatically to newly created user accounts.',
        type: 'select',
        defaultValue: 'en',
        options: [
          { value: 'en', label: 'English' },
          { value: 'es', label: 'Español' },
          { value: 'fr', label: 'Français' },
          { value: 'de', label: 'Deutsch' },
          { value: 'he', label: 'עברית' },
          { value: 'ar', label: 'العربية' },
        ],
      },
      { key: 'trial_days', label: 'New signup trial length', description: 'Number of complimentary Premium trial days granted to newly registered users.', type: 'number', defaultValue: '0', suffix: 'days' },
      { key: 'enable_public_templates', label: 'Community templates directory', description: 'Allow users to publish and browse shared templates.', type: 'boolean', defaultValue: 'true' },
    ],
  },
  {
    id: 'pricing',
    label: 'Plans & pricing',
    description: 'Monthly plan prices and billing rules synced directly to checkout.',
    rows: [
      { key: 'price_pro_monthly', label: 'Pro plan price', description: 'Monthly price shown on the pricing page for the Pro plan.', type: 'currency', defaultValue: '9.99', suffix: '$/mo' },
      { key: 'price_premium_monthly', label: 'Premium plan price', description: 'Monthly price shown on the pricing page for the Premium plan.', type: 'currency', defaultValue: '4.99', suffix: '$/mo' },
      { key: 'price_family_monthly', label: 'Team / Family seat price', description: 'Monthly per-organization price for shared workspaces.', type: 'currency', defaultValue: '19.99', suffix: '$/mo' },
      { key: 'annual_discount_percent', label: 'Annual billing discount', description: 'Percentage discount applied when users choose yearly subscriptions.', type: 'number', defaultValue: '20', suffix: '%' },
      { key: 'enable_coupons', label: 'Promo coupons enabled', description: 'Allow users to redeem promo codes during plan checkout.', type: 'boolean', defaultValue: 'true' },
    ],
  },
  {
    id: 'features',
    label: 'Feature gates',
    description: 'Configure minimum plan tier required to access major platform capabilities.',
    rows: [
      { key: 'feature_ai_tier', label: 'AI Assistant access tier', description: 'Minimum subscription tier allowed to send prompts to Planora AI.', type: 'select', defaultValue: 'premium', options: TIER_GATE_OPTIONS },
      { key: 'feature_workspaces_tier', label: 'Multi-workspace organizations', description: 'Minimum tier required to create or switch multiple team workspaces.', type: 'select', defaultValue: 'pro', options: TIER_GATE_OPTIONS },
      { key: 'feature_whiteboard_tier', label: 'Collaborative whiteboards', description: 'Minimum tier required to create interactive whiteboards.', type: 'select', defaultValue: 'premium', options: TIER_GATE_OPTIONS },
      { key: 'feature_deepfocus_tier', label: 'Deep Focus timer & logs', description: 'Minimum tier required for uninterrupted Deep Focus sessions.', type: 'select', defaultValue: 'free', options: TIER_GATE_OPTIONS },
      { key: 'feature_collaboration_tier', label: 'Real-time team collaboration', description: 'Minimum tier required to invite members and use project collaboration tools.', type: 'select', defaultValue: 'pro', options: TIER_GATE_OPTIONS },
    ],
  },
  {
    id: 'feature-toggles',
    label: 'Feature toggles',
    description: 'Switch whole product areas on or off for every user. Disabled areas answer 403 server-side.',
    rows: [
      { key: 'feature_ai_enabled', label: 'AI assistant', description: 'Planora AI chat, smart suggestions and AI task breakdowns.', type: 'boolean', defaultValue: 'true' },
      { key: 'feature_project_chat_enabled', label: 'Project chat', description: 'Team chat dock and file sharing inside shared projects.', type: 'boolean', defaultValue: 'true' },
      { key: 'feature_templates_enabled', label: 'Templates', description: 'Task, note, goal and habit templates, including the template gallery.', type: 'boolean', defaultValue: 'true' },
      { key: 'feature_integrations_enabled', label: 'Integrations', description: 'ClickUp and Trello connections and imports (overrides the per-provider switches).', type: 'boolean', defaultValue: 'true' },
      { key: 'feature_whiteboards_enabled', label: 'Whiteboards', description: 'Collaborative whiteboards and canvases.', type: 'boolean', defaultValue: 'true' },
      { key: 'feature_deepfocus_enabled', label: 'Deep Focus', description: 'Deep Focus timer sessions and focus logs.', type: 'boolean', defaultValue: 'true' },
    ],
  },
  {
    id: 'usage-limits',
    label: 'Usage limits',
    description: 'Per-plan quotas enforced by the backend when creating items or uploading.',
    rows: [
      { key: 'free_tier_task_limit', label: 'Free task limit', description: 'Maximum active tasks a Free user can have on their board.', type: 'number', defaultValue: '40', suffix: 'tasks' },
      { key: 'free_tier_project_limit', label: 'Free project limit', description: 'Maximum projects owned by a Free account.', type: 'number', defaultValue: '3', suffix: 'projects' },
      { key: 'free_tier_goal_limit', label: 'Free goal limit', description: 'Maximum active goals allowed on the Free plan.', type: 'number', defaultValue: '5', suffix: 'goals' },
      { key: 'free_tier_habit_limit', label: 'Free habit limit', description: 'Maximum tracked habits allowed on the Free plan.', type: 'number', defaultValue: '4', suffix: 'habits' },
      { key: 'max_attachment_mb', label: 'Attachment size limit', description: 'Maximum upload size for task, document, and project chat attachments.', type: 'number', defaultValue: '25', suffix: 'MB' },
      { key: 'max_project_members', label: 'Max members per project', description: 'Upper limit of collaborators inside a single shared project.', type: 'number', defaultValue: '50', suffix: 'users' },
    ],
  },
  {
    id: 'security',
    label: 'Sign-in and security',
    description: 'Password strength, session TTLs, and authentication policies.',
    rows: [
      { key: 'min_password_length', label: 'Minimum password length', description: 'Shortest password allowed during sign-up or password reset.', type: 'number', defaultValue: '8', suffix: 'chars' },
      { key: 'password_require_uppercase', label: 'Require an uppercase letter', description: 'New and reset passwords must contain at least one A–Z character.', type: 'boolean', defaultValue: 'false' },
      { key: 'password_require_number', label: 'Require a number', description: 'New and reset passwords must contain at least one digit.', type: 'boolean', defaultValue: 'false' },
      { key: 'password_require_symbol', label: 'Require a symbol', description: 'New and reset passwords must contain at least one non-alphanumeric character.', type: 'boolean', defaultValue: 'false' },
      { key: 'session_timeout_hours', label: 'Session expiration window', description: 'Idle/token validity period before users need to sign in again.', type: 'number', defaultValue: '168', suffix: 'hours' },
      { key: 'max_login_attempts', label: 'Max failed login attempts', description: 'Failed login tries allowed before temporary account cooldown.', type: 'number', defaultValue: '5', suffix: 'tries' },
      { key: 'allow_google_auth', label: 'Google Sign-In enabled', description: 'Allow signing in or creating accounts via Google OAuth.', type: 'boolean', defaultValue: 'true' },
      { key: 'enforce_2fa_admins', label: 'Require 2FA for admins', description: 'Require two-factor verification before opening Admin Dashboard.', type: 'boolean', defaultValue: 'false' },
    ],
  },
  {
    id: 'rate-limits',
    label: 'Rate limits',
    description: 'Per-client request budgets enforced by the API (15-minute rolling window).',
    rows: [
      { key: 'rate_limit_api_per_15min', label: 'API requests per client', description: 'Maximum API calls one client can make every 15 minutes before receiving 429 responses.', type: 'number', defaultValue: '1500', suffix: 'req / 15 min' },
      { key: 'rate_limit_ai_per_15min', label: 'AI requests per client', description: 'Maximum AI assistant calls one client can make every 15 minutes.', type: 'number', defaultValue: '100', suffix: 'req / 15 min' },
    ],
  },
  {
    id: 'appearance-defaults',
    label: 'Appearance defaults',
    description: 'Theme and accent color assigned to newly created accounts.',
    rows: [
      {
        key: 'default_theme', label: 'Default theme', description: 'Theme new accounts start with. Users can change it later in Settings.', type: 'select', defaultValue: 'system',
        options: [
          { value: 'system', label: 'Match system' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ],
      },
      {
        key: 'default_accent_color', label: 'Default accent color', description: 'Accent color new accounts start with.', type: 'select', defaultValue: '#000000',
        options: [
          { value: '#000000', label: 'Graphite' },
          { value: '#2563EB', label: 'Blue' },
          { value: '#7C3AED', label: 'Violet' },
          { value: '#059669', label: 'Emerald' },
          { value: '#D97706', label: 'Amber' },
          { value: '#DC2626', label: 'Red' },
          { value: '#DB2777', label: 'Pink' },
        ],
      },
    ],
  },
  {
    id: 'integrations',
    label: 'Integrations',
    description: 'Enable connected apps and store ClickUp/Trello OAuth credentials live.',
    rows: [
      { key: 'enable_clickup_integration', label: 'ClickUp integration enabled', description: 'Show ClickUp import & OAuth connection in user account settings.', type: 'boolean', defaultValue: 'true' },
      { key: 'integration_clickup_client_id', label: 'ClickUp OAuth Client ID', description: 'Used when users click Sign in with ClickUp (overrides env if set).', type: 'text', defaultValue: '', allowEmpty: true },
      { key: 'integration_clickup_client_secret', label: 'ClickUp OAuth Client Secret', description: 'Private secret for exchanging ClickUp authorization codes.', type: 'password', defaultValue: '', allowEmpty: true },
      { key: 'enable_trello_integration', label: 'Trello integration enabled', description: 'Show Trello sync & OAuth connection in user account settings.', type: 'boolean', defaultValue: 'true' },
      { key: 'integration_trello_api_key', label: 'Trello Power-Up API Key', description: 'Enables "Sign in with Trello" (from trello.com/power-ups/admin). Add this app\'s URL to the Power-Up\'s Allowed origins. The TRELLO_API_KEY env var takes precedence.', type: 'text', defaultValue: '', allowEmpty: true },
      { key: 'enable_google_calendar_sync', label: 'Google Calendar sync enabled', description: 'Allow connecting and two-way syncing tasks with Google Calendar.', type: 'boolean', defaultValue: 'true' },
    ],
  },
  {
    id: 'notifications',
    label: 'Notifications & banners',
    description: 'Global banners, automated digests, and overdue reminder controls.',
    rows: [
      { key: 'announcement_banner', label: 'Announcement banner', description: 'Show a dismissible announcement banner to all users.', type: 'boolean', defaultValue: 'false' },
      { key: 'announcement_banner_message', label: 'Announcement message', description: 'The text shown in the announcement banner.', type: 'text', defaultValue: '', allowEmpty: true },
      {
        key: 'announcement_banner_tone', label: 'Announcement style', description: 'Color of the announcement banner.', type: 'select', defaultValue: 'info',
        options: [
          { value: 'info', label: 'Info (blue)' },
          { value: 'success', label: 'Success (green)' },
          { value: 'warning', label: 'Warning (amber)' },
          { value: 'critical', label: 'Critical (red)' },
        ],
      },
      { key: 'announcement_banner_link', label: 'Announcement link', description: 'Optional "Learn more" link (https://… or an in-app path like /whats-new).', type: 'text', defaultValue: '', allowEmpty: true },
      { key: 'enable_digest_emails', label: 'Weekly digest emails', description: 'Send scheduled weekly productivity summary emails to opted-in users.', type: 'boolean', defaultValue: 'true' },
      { key: 'enable_overdue_reminders', label: 'Automated overdue alerts', description: 'Trigger background smart alerts for approaching or overdue deadlines.', type: 'boolean', defaultValue: 'true' },
      { key: 'welcome_email_enabled', label: 'Onboarding welcome email', description: 'Send an automated welcome guide email immediately on signup.', type: 'boolean', defaultValue: 'true' },
    ],
  },
  {
    id: 'support',
    label: 'Support desk and response times',
    description: 'Contact destinations and ticket rules used by the support portal.',
    rows: [
      { key: 'support_contact_email', label: 'Support contact email', description: 'Displayed on the public Support page and ticket fallback emails.', type: 'text', defaultValue: 'support@myplanner.app' },
      { key: 'support_auto_response_time', label: 'Auto-response target', description: 'Target time within which support replies to a new ticket.', type: 'number', defaultValue: '24', suffix: 'hours' },
      { key: 'support_ticket_max_open', label: 'Max open tickets per user', description: 'Limit concurrent open tickets created by one account.', type: 'number', defaultValue: '10', suffix: 'tickets' },
      { key: 'support_allow_attachments', label: 'Allow ticket file uploads', description: 'Permit users to attach screenshots and logs to support messages.', type: 'boolean', defaultValue: 'true' },
      { key: 'support_portal_notice', label: 'Support header notice', description: 'Optional notice displayed above the ticket creation form.', type: 'text', defaultValue: '', allowEmpty: true },
    ],
  },
];

const xpD = SETTINGS_DEFAULTS;
const n = (key: SettingsKey, label: string, description: string, suffix?: string): SystemSetting =>
  ({ key, label, description, type: 'number', defaultValue: String(xpD[key]), suffix });
const tierLimitRows = (tier: 'free' | 'premium' | 'pro'): SystemSetting[] => ([
  { name: 'activeTasks', label: 'Active tasks', suffix: 'tasks' },
  { name: 'activeNotes', label: 'Active notes', suffix: 'notes' },
  { name: 'projects', label: 'Projects', suffix: 'projects' },
  { name: 'tags', label: 'Tags', suffix: 'tags' },
  { name: 'taskTemplates', label: 'Saved templates', suffix: 'templates' },
  { name: 'aiDailyMessages', label: 'AI messages per day', suffix: 'per day' },
] as const).map(r => ({
  key: planLimitKey(tier, r.name), label: `${tier[0].toUpperCase()}${tier.slice(1)}: ${r.label}`,
  description: 'Leave empty to use the built-in default. 0 = unlimited.', type: 'number' as const, defaultValue: '', suffix: r.suffix, allowEmpty: true,
}));

const EXTRA_SETTINGS_GROUPS: SystemSettingGroup[] = [
  {
    id: 'referrals',
    label: 'Referrals & credits',
    description: 'Rewards for inviting friends and payouts for creators.',
    rows: [
      n(SETTINGS_KEYS.referralFriendDiscountPct, 'Friend discount', 'Discount the invited friend gets on their first paid plan.', '%'),
      n(SETTINGS_KEYS.referralCreditsPerReferral, 'Credits per referral', 'Credits the inviter earns when a friend signs up and upgrades.', 'credits'),
      n(SETTINGS_KEYS.referralCreatorCutPct, 'Creator cut', 'Share of each referred payment paid to a creator.', '%'),
      n(SETTINGS_KEYS.referralCreatorEarningMonths, 'Creator earning length', 'How long a creator keeps earning from one referred user.', 'months'),
      n(SETTINGS_KEYS.referralMinPayoutUsd, 'Minimum payout', 'Smallest balance a creator can withdraw.', 'USD'),
    ],
  },
  {
    id: 'xp-streaks',
    label: 'Mascot, XP and streaks',
    description: 'XP per action, daily caps, streak freezes and level thresholds.',
    rows: [
      n(SETTINGS_KEYS.xpSubtask, 'XP per subtask', 'XP for finishing a subtask.', 'XP'),
      n(SETTINGS_KEYS.xpTask, 'XP per task', 'XP for finishing a task.', 'XP'),
      n(SETTINGS_KEYS.xpNoteFinished, 'XP per finished note', 'XP for marking a note as finished.', 'XP'),
      n(SETTINGS_KEYS.xpChecklist, 'XP per checklist', 'XP for completing a whole checklist.', 'XP'),
      n(SETTINGS_KEYS.xpFocusPerMinute, 'Focus XP per minute', 'XP for each minute of a Deep Focus session.', 'XP/min'),
      n(SETTINGS_KEYS.xpFocusBonus, 'Focus session bonus', 'Extra XP for finishing a full focus session.', 'XP'),
      n(SETTINGS_KEYS.xpDailyCapNotesChecklists, 'Daily cap: notes + checklists', 'Most XP a user can earn per day from notes and checklists combined.', 'XP/day'),
      n(SETTINGS_KEYS.xpDailyCapFocus, 'Daily cap: focus', 'Most XP a user can earn per day from Deep Focus.', 'XP/day'),
      n(SETTINGS_KEYS.xpMinFocusMinutes, 'Minimum focus session', 'Shorter sessions earn no XP.', 'min'),
      n(SETTINGS_KEYS.xpMinChecklistItems, 'Minimum checklist items', 'Checklists with fewer items earn no XP.', 'items'),
      n(SETTINGS_KEYS.streakFreezesFree, 'Streak freezes: Free', 'Streak freezes per month on the Free plan.', 'per month'),
      n(SETTINGS_KEYS.streakFreezesPremium, 'Streak freezes: Premium', 'Streak freezes per month on Premium.', 'per month'),
      n(SETTINGS_KEYS.streakFreezesPro, 'Streak freezes: Pro', 'Streak freezes per month on Pro.', 'per month'),
      { key: SETTINGS_KEYS.xpLevelThresholds, label: 'Level thresholds', description: 'Total XP needed for each level, comma-separated and increasing (level 1 starts at 0).', type: 'text', defaultValue: (xpD[SETTINGS_KEYS.xpLevelThresholds] as number[]).join(', ') },
    ],
  },
  {
    id: 'plan-limits',
    label: 'Plans & limits',
    description: 'Per-plan limits for Free, Premium and Pro. Empty uses the built-in default.',
    rows: [...tierLimitRows('free'), ...tierLimitRows('premium'), ...tierLimitRows('pro')],
  },
  {
    id: 'discounts',
    label: 'Discounts & coupons',
    description: 'Promo codes and automatic discounts at checkout.',
    rows: [
      { key: 'enable_coupons', label: 'Promo coupons enabled', description: 'Allow users to redeem promo codes during plan checkout.', type: 'boolean', defaultValue: 'true' },
      { key: 'annual_discount_percent', label: 'Annual billing discount', description: 'Discount when users choose yearly billing.', type: 'number', defaultValue: '20', suffix: '%' },
      { key: 'first_purchase_discount_pct', label: 'First purchase discount', description: 'Automatic discount on a user\'s first paid month. 0 = off.', type: 'number', defaultValue: '0', suffix: '%' },
      { key: 'max_coupon_discount_pct', label: 'Maximum coupon discount', description: 'Upper limit for any single coupon.', type: 'number', defaultValue: '100', suffix: '%' },
      { key: 'allow_coupon_stacking', label: 'Allow stacking with referral discount', description: 'Let a coupon combine with the referral friend discount.', type: 'boolean', defaultValue: 'false' },
    ],
  },
  {
    id: 'maintenance',
    label: 'Maintenance & announcements',
    description: 'Maintenance mode and the app-wide announcement banner.',
    rows: [],
  },
];

const MAINTENANCE_KEYS = new Set(['maintenance_mode', 'maintenance_message', 'announcement_banner', 'announcement_banner_message', 'announcement_banner_tone', 'announcement_banner_link']);
const DISCOUNT_KEYS = new Set(['enable_coupons', 'annual_discount_percent']);
export const ALL_SETTINGS_GROUPS: SystemSettingGroup[] = (() => {
  const allRows = SETTINGS_GROUPS.flatMap(g => g.rows);
  const base = SETTINGS_GROUPS.map(g => ({
    ...g,
    label: g.id === 'notifications' ? 'Notifications & Emails' : g.label,
    description: g.id === 'notifications' ? 'Weekly digests, reminder alerts and onboarding emails.' : g.description,
    rows: g.rows.filter(r => !MAINTENANCE_KEYS.has(r.key) && !DISCOUNT_KEYS.has(r.key)),
  }));
  const extra = EXTRA_SETTINGS_GROUPS.map(g => g.id === 'maintenance'
    ? { ...g, rows: [...MAINTENANCE_KEYS].map(k => allRows.find(r => r.key === k)).filter(Boolean) as SystemSetting[] }
    : g);
  const byId = (id: string) => [...base, ...extra].find(g => g.id === id)!;
  const order = ['platform-access', 'maintenance', 'pricing', 'plan-limits', 'discounts', 'referrals', 'xp-streaks', 'features', 'feature-toggles', 'usage-limits', 'notifications', 'security', 'rate-limits', 'appearance-defaults', 'integrations', 'support'];
  const ordered = order.map(byId).filter(Boolean);
  return [...ordered, ...[...base, ...extra].filter(g => !order.includes(g.id))];
})();
