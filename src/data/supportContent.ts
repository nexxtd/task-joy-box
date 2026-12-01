import type { IllustrationKey } from '@/assets/support/SupportIllustrations';

// ─────────────────────────────────────────────────────────────────────────────
// Support centre content: topics, FAQs, step-by-step guides and quick links.
// Numbers here mirror the defaults in server/lib/xpRules.ts, referralRules.ts
// and pricing.ts. Admins can change some of them, so answers say "by default"
// where that applies.
// ─────────────────────────────────────────────────────────────────────────────

export type SupportCategoryId =
  | 'getting-started' | 'tasks' | 'notes' | 'projects' | 'calendar-ai' | 'focus'
  | 'mascot' | 'referrals' | 'billing' | 'integrations' | 'account' | 'organizations';

export type SupportIcon =
  | 'rocket' | 'check' | 'note' | 'folder' | 'calendar' | 'timer' | 'paw' | 'gift'
  | 'card' | 'plug' | 'shield' | 'building';

export interface SupportCategory {
  id: SupportCategoryId;
  label: string;
  description: string;
  icon: SupportIcon;
  illustration: IllustrationKey;
  /** Tailwind classes for the small coloured icon chip. */
  tone: string;
}

export const SUPPORT_CATEGORIES: SupportCategory[] = [
  { id: 'getting-started', label: 'Getting started', description: 'Your first tour: layout, dashboard, first task.', icon: 'rocket', illustration: 'welcome', tone: 'bg-sky-500/10 text-sky-600 dark:text-sky-400' },
  { id: 'tasks', label: 'Tasks', description: 'Boards, sub-tasks, checklists, priorities and files.', icon: 'check', illustration: 'kanban', tone: 'bg-blue-500/10 text-blue-600 dark:text-blue-400' },
  { id: 'notes', label: 'Notes', description: 'Write, tag, pin and finish notes.', icon: 'note', illustration: 'notes', tone: 'bg-amber-500/10 text-amber-600 dark:text-amber-400' },
  { id: 'projects', label: 'Projects', description: 'Shared boards, invites, members and columns.', icon: 'folder', illustration: 'projects', tone: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400' },
  { id: 'calendar-ai', label: 'Calendar & AI', description: 'Scheduling, Smart Schedule and the AI assistant.', icon: 'calendar', illustration: 'calendar', tone: 'bg-teal-500/10 text-teal-600 dark:text-teal-400' },
  { id: 'focus', label: 'Deep Focus', description: 'Timed sessions tied to one task.', icon: 'timer', illustration: 'deepFocus', tone: 'bg-violet-500/10 text-violet-600 dark:text-violet-400' },
  { id: 'mascot', label: 'Mascot, XP & streaks', description: 'Levels, XP, streaks, freezes and your mascot.', icon: 'paw', illustration: 'mascot', tone: 'bg-orange-500/10 text-orange-600 dark:text-orange-400' },
  { id: 'referrals', label: 'Referrals & creators', description: 'Invite friends, earn credits, creator earnings.', icon: 'gift', illustration: 'referrals', tone: 'bg-pink-500/10 text-pink-600 dark:text-pink-400' },
  { id: 'billing', label: 'Plans & billing', description: 'Free, Premium, Pro, codes, refunds, cancelling.', icon: 'card', illustration: 'plans', tone: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  { id: 'integrations', label: 'Integrations', description: 'Trello, ClickUp, file import and Google Calendar.', icon: 'plug', illustration: 'integrations', tone: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400' },
  { id: 'account', label: 'Account & security', description: 'Profile, two-factor, privacy and deleting data.', icon: 'shield', illustration: 'security', tone: 'bg-slate-500/10 text-slate-600 dark:text-slate-300' },
  { id: 'organizations', label: 'Organizations', description: 'Family and School plans, seats and admins.', icon: 'building', illustration: 'organizations', tone: 'bg-rose-500/10 text-rose-600 dark:text-rose-400' },
];

export const categoryById = (id: string | null | undefined): SupportCategory | undefined =>
  SUPPORT_CATEGORIES.find(c => c.id === id);

// ─────────────────────────────────────────────────────────────────────────────
// FAQs
// ─────────────────────────────────────────────────────────────────────────────

export interface FaqItem {
  id: string;
  category: SupportCategoryId;
  question: string;
  answer: string;
  /** Guide to open for the full walkthrough. */
  guideId?: string;
  popular?: boolean;
}

export const FAQS: FaqItem[] = [
  // Getting started
  { id: 'what-is', category: 'getting-started', popular: true, guideId: 'gs-welcome', question: 'What is My Planner?', answer: 'My Planner keeps your tasks, notes, projects, calendar, focus sessions and an AI assistant in one app. Everything syncs to your account, so you can pick up on any device where you sign in.\n\nA mascot keeps you company along the way. You earn XP for finishing work, level up and unlock outfits, and build a daily streak.' },
  { id: 'where-start', category: 'getting-started', guideId: 'gs-first-day', question: 'Where should I start?', answer: 'A good first ten minutes:\n1. Add three tasks you need to do this week on the Tasks page.\n2. Give one a due date so it shows on the Calendar.\n3. Open it and start a short Deep Focus session.\n4. Customise your Dashboard with the widgets you care about.\n\nYou can replay the guided tutorial at any time from Settings > Appearance > Redo Tutorial.' },
  { id: 'devices', category: 'getting-started', question: 'Does it work on my phone?', answer: 'Yes. My Planner runs in any modern browser on desktop, tablet and phone, and the layout adapts to small screens. On mobile the sidebar becomes a menu and boards scroll sideways. Your data is saved to your account, so changes appear on every device after a refresh.' },
  { id: 'dashboard-widgets', category: 'getting-started', guideId: 'gs-dashboard', question: 'How do I customise the dashboard?', answer: 'On the Dashboard, click Customize Dashboard. Add widgets from the panel, drag them to rearrange, and resize them from the corner. Reset puts the default layout back.\n\nHow many widgets you can place depends on your plan: up to 8 on Free, 14 on Premium and unlimited on Pro.' },
  { id: 'language-theme', category: 'getting-started', question: 'Can I change the theme, colour or language?', answer: 'Yes. Settings > Appearance has Light, Dark and System themes, an accent colour picker and font choices. The app language can be changed from the language menu, and dates and numbers follow it. Custom colours and fonts are part of Premium and Pro.' },
  { id: 'shortcuts', category: 'getting-started', question: 'Are there keyboard shortcuts?', answer: 'Yes. Open Settings > Shortcuts to see every shortcut, and add your own for the actions you use most. The global search opens with Ctrl+K (Cmd+K on Mac) and finds tasks, notes, projects and settings.' },

  // Tasks
  { id: 'create-task', category: 'tasks', popular: true, guideId: 'tasks-managing', question: 'How do I create a task?', answer: 'Click "+ Add task" at the bottom of any column on your board, or use the quick-add bar on the Tasks page. Give it a title, then set a priority (Low, Medium, High or Urgent), a due date and an optional description.\n\nOpen the task card later to add sub-tasks, checklists, labels, attachments or to start a Deep Focus session.' },
  { id: 'create-subtasks', category: 'tasks', guideId: 'tasks-subtasks', question: 'How do I create sub-tasks?', answer: 'Open a task and click "Add sub-task" in the Sub-tasks section. Type a title and press Enter. Each sub-task can be ticked off on its own, and the parent card shows a progress bar.\n\nEvery sub-task you complete earns 5 XP.' },
  { id: 'subtask-vs-checklist', category: 'tasks', guideId: 'tasks-subtasks', question: 'What is the difference between sub-tasks and checklists?', answer: 'Sub-tasks are smaller pieces of work inside a task. Each one earns 5 XP when you tick it.\n\nChecklists are ordered lists of steps, such as a packing list or a release checklist. A checklist earns 10 XP once every item is ticked, as long as it has at least 3 items.\n\nFree plans allow up to 20 sub-tasks and 20 checklists per task.' },
  { id: 'complete-task', category: 'tasks', question: 'How do I complete a task, and what happens to it?', answer: 'Drag it to your Done column or tick Completed inside the task. You earn 10 XP. Completed tasks stay pinned at the bottom of their column and are cleared automatically after 5 days to keep boards tidy.\n\nIf you un-complete a task, its XP is taken back, so you can never earn twice for the same task.' },
  { id: 'priorities', category: 'tasks', guideId: 'tasks-priority', question: 'How do priorities and auto-sort work?', answer: 'Every task has a priority: Urgent (red), High (orange), Medium (yellow), Low (blue) or None. Turn on Auto-sort in Settings > Appearance to keep the most urgent tasks at the top of each column.' },
  { id: 'recurring', category: 'tasks', question: 'Can tasks repeat?', answer: 'Yes. In the task editor, set a repeat pattern (daily, weekly or monthly). When you complete the task, the next one is created automatically with the next due date.' },
  { id: 'attachments', category: 'tasks', guideId: 'tasks-attachments', question: 'Can I attach files to tasks?', answer: 'Yes, on Premium and Pro. Premium allows 15 files and 15 images per task at up to 10 MB each. Pro allows 25 of each at up to 25 MB each. Open a task, scroll to Attachments and click "Attach file".' },
  { id: 'task-limits', category: 'tasks', question: 'How many tasks can I have?', answer: 'Free: up to 25 active tasks. Premium: up to 100. Pro: unlimited. Completed tasks do not count toward the limit.' },
  { id: 'list-view', category: 'tasks', question: 'Is there a list view as well as the board?', answer: 'Yes. Switch between Board and List with the view toggle at the top of the Tasks page. List view is handy for sorting and scanning many tasks at once. Both views show the same tasks.' },
  { id: 'templates', category: 'tasks', question: 'What are templates?', answer: 'Templates are reusable task or note layouts, such as a weekly review or a meeting note. Create and manage them in Settings > Templates or on the Templates page. Free plans can keep 5 templates, Premium more, and Pro unlimited.' },

  // Notes
  { id: 'notes-create', category: 'notes', guideId: 'notes-create', question: 'How do I create a note?', answer: 'Go to Notes and click "New Note". Add a title, write your content and pick a background colour. Notes save automatically as you type.' },
  { id: 'notes-finish', category: 'notes', popular: true, guideId: 'notes-finish', question: 'What does "Mark as finished" do on a note?', answer: 'It marks the note as done without moving or deleting it. The first time a note is finished you earn 5 XP. Marking it unfinished takes those XP back.\n\nXP from notes and checklists together is capped at 50 XP per day by default.' },
  { id: 'notes-tags', category: 'notes', guideId: 'notes-tags', question: 'How do tags work?', answer: 'Open a note and click "Add tag" to pick an existing tag or create one with a colour. Filter notes by clicking a tag in the filter bar. Free plans can create up to 10 tags.' },
  { id: 'notes-pin', category: 'notes', guideId: 'notes-pin', question: 'Can I pin notes to the top?', answer: 'Yes. Click the pin icon on a note card or inside the note. Pinned notes stay at the top of the grid. Click the pin again to unpin.' },
  { id: 'notes-limit', category: 'notes', question: 'Is there a limit on notes?', answer: 'Free: 25 active notes. Premium: 100. Pro: unlimited. Pro also includes the AI Note Builder and note analysis.' },

  // Projects
  { id: 'projects-what', category: 'projects', guideId: 'projects-create', question: 'What is the difference between Tasks and Projects?', answer: 'Tasks is your private board. Projects are shared boards: everyone you invite sees and edits the same tasks in real time. Use Projects for team work, group assignments or shared household jobs.' },
  { id: 'projects-invite', category: 'projects', popular: true, guideId: 'projects-invite', question: 'How do I invite someone to a project?', answer: 'Open the project settings and copy the invite code. Your collaborator enters it on the Projects page under "Join a project". New people join as Members, who can create, edit and move tasks. Owners can rename the project, change settings and remove members.' },
  { id: 'projects-limits', category: 'projects', question: 'How many projects and members can I have?', answer: 'Free: 5 projects with up to 10 members each. Premium: 15 projects with up to 15 members each. Pro: 20 projects with up to 20 members each.' },
  { id: 'delete-row', category: 'projects', guideId: 'projects-columns', question: 'How do I delete a column on a project board?', answer: 'Hover over the column header, open its menu and choose "Delete Column". You will be asked to confirm first. Every task in that column is deleted too, so move anything you want to keep before you delete.' },
  { id: 'projects-leave', category: 'projects', question: 'How do I leave or delete a project?', answer: 'Members can leave from the project settings. The owner can delete the project from the same place. Deleting removes the board for everyone and can\'t be undone.' },

  // Calendar & AI
  { id: 'use-calendar', category: 'calendar-ai', guideId: 'cal-overview', question: 'How do I use the calendar?', answer: 'Open Calendar from the sidebar. Any task with a due date appears on the right day. Switch between Day, Week and Month views, click an empty slot to add a time block, and drag blocks to reschedule.' },
  { id: 'schedule-calendar', category: 'calendar-ai', guideId: 'cal-schedule', question: 'How do I schedule tasks on the calendar?', answer: 'Set a due date and, optionally, a time in the task editor. The task then appears on the Calendar. Drag it to another slot to change its date. To plan automatically, use Smart Schedule in the Calendar header.' },
  { id: 'smart-schedule', category: 'calendar-ai', guideId: 'cal-smart', question: 'What is Smart Schedule?', answer: 'Smart Schedule arranges your open tasks into free time slots. It looks at priority, due dates, how long tasks take, your existing blocks and your energy profile (set in Settings > Energy Levels). You review the plan before accepting it.' },
  { id: 'ai-assistant', category: 'calendar-ai', popular: true, guideId: 'ai-chat', question: 'How do I use the AI assistant?', answer: 'Open AI Chat from the sidebar and type what you need, for example "Create a task to review the Q3 report by Friday, high priority". The assistant can create and update tasks, suggest priorities, build schedules and answer questions about your workload.\n\nPremium includes 20 AI messages per day. Pro adds the AI Task and Note Builders and task and note analysis.' },
  { id: 'energy', category: 'calendar-ai', question: 'What is the Energy Tracker?', answer: 'Log how much energy you have in the morning, at midday and in the afternoon. Dashboard widgets and Smart Schedule use these logs to suggest the right kind of task for each part of your day. Set your usual pattern in Settings > Energy Levels.' },

  // Deep Focus
  { id: 'deep-focus', category: 'focus', popular: true, guideId: 'focus-start', question: 'What is Deep Focus?', answer: 'Deep Focus is a distraction-free timer tied to one task. The screen clears down to the task name, a timer and your mascot. When you stop, the session is saved to Settings > History > Deep Focus so you can see how much focused time you put in.' },
  { id: 'deep-focus-mode', category: 'focus', guideId: 'focus-start', question: 'How do I start a Deep Focus session?', answer: 'Open any task and click "Start Deep Focus". Press play to begin, pause for a break and stop when you are done. The session saves automatically when you stop.' },
  { id: 'focus-xp', category: 'focus', guideId: 'mascot-xp', question: 'How much XP does Deep Focus give?', answer: 'By default you earn 1 XP for every focused minute, plus a 10 XP bonus for finishing the session. A session has to last at least 5 minutes to earn XP.\n\nFocus XP is capped at 150 XP per day, so long marathons don\'t outweigh steady daily work.' },
  { id: 'focus-history', category: 'focus', question: 'Where can I see my past focus sessions?', answer: 'Settings > History > Deep Focus lists every session with the task, the length and whether it was completed or partial. Focus time also feeds the Insights page and dashboard widgets.' },
  { id: 'focus-leave', category: 'focus', question: 'What if I stop a session early?', answer: 'Press stop whenever you need to. The session is saved with the time you focused, and your history marks it as partial instead of completed. A session has to last at least 5 minutes to earn XP.' },

  // Mascot, XP & streaks
  { id: 'xp-how', category: 'mascot', popular: true, guideId: 'mascot-xp', question: 'How do I earn XP?', answer: 'By default:\n• Complete a task: 10 XP\n• Complete a sub-task: 5 XP\n• Finish a note: 5 XP\n• Complete a checklist (3+ items): 10 XP\n• Deep Focus: 1 XP per minute, plus a 10 XP bonus for finishing\n\nDaily caps: notes and checklists together give up to 50 XP a day, and focus up to 150 XP a day. Tasks and sub-tasks have no cap.' },
  { id: 'xp-undo', category: 'mascot', question: 'Why did my XP go down?', answer: 'Undoing an action takes back exactly the XP it gave. If you un-tick a task, sub-task or checklist, or mark a note unfinished, those XP are removed. Ticking it again gives them back once.' },
  { id: 'levels', category: 'mascot', guideId: 'mascot-xp', question: 'How do levels work?', answer: 'Your total XP decides your level. Level 2 needs 50 XP, level 3 needs 120, level 5 needs 350, and level 10 needs 1,650. Each level takes a bit more than the last. The level bar on your dashboard shows how many XP you need for the next one, and a pop-up tells you what you unlocked.' },
  { id: 'mascot-what', category: 'mascot', guideId: 'mascot-customise', question: 'What does the mascot do?', answer: 'Your mascot sits on the dashboard and keeps you company in Deep Focus. It cheers when you finish things and can nudge you about due tasks, your streak in the evening and focus time.\n\nChange how often it nudges you in Settings > Notifications: Off, Low (1 a day), Normal (3 a day) or High (6 a day).' },
  { id: 'mascot-unlock', category: 'mascot', guideId: 'mascot-customise', question: 'How do I unlock outfits and new mascots?', answer: 'Outfits (hats, tops, bottoms, shoes and accessories) unlock as you level up. Most are free, and a few rare ones need Premium.\n\nAnimals depend on your plan: Free keeps the red panda, Premium unlocks the otter, owl, axolotl, corgi and cat as you level up, and Pro unlocks every animal straight away (including the capybara, octopus, beaver and fox). Pick them in Settings > Mascot.' },
  { id: 'mascot-downgrade', category: 'mascot', question: 'What happens to my mascot if my plan ends?', answer: 'Your choices are kept. Anything your plan no longer includes switches back to the default while you are on Free, and comes back as soon as you renew.' },
  { id: 'streak-how', category: 'mascot', popular: true, guideId: 'mascot-streaks', question: 'How do streaks work?', answer: 'Your streak counts days in a row on which you earned XP. Today doesn\'t break it until the day is over. If you haven\'t done anything yet today, your streak is "at risk" and the mascot may remind you in the evening.\n\nDays use your local time zone.' },
  { id: 'freezes', category: 'mascot', guideId: 'mascot-streaks', question: 'What are streak freezes?', answer: 'A freeze covers one missed day so your streak survives. Freezes are used automatically. By default you get 1 per 30 days on Free, 2 on Premium and 4 on Pro.\n\nTwo missed days in a row always break the streak, even if you have freezes left. Frozen days keep your streak alive but don\'t count toward your best streak.' },

  // Referrals & creators
  { id: 'referral-how', category: 'referrals', popular: true, guideId: 'ref-invite', question: 'How does the referral program work?', answer: 'Share your code or link from Settings > Referrals. By default, friends who sign up with it get 10% off their first paid month, and you get 10 credits when they pay. Spend credits on free plan time.' },
  { id: 'referral-rewards', category: 'referrals', guideId: 'ref-invite', question: 'What can I spend referral credits on?', answer: 'Default rewards:\n• 20 credits: 7 days of Premium\n• 50 credits: 1 month of Premium\n• 100 credits: 1 month of Pro\n\nIf you already pay for a plan, reward days wait in a bank and start when your current period ends. Credits can\'t be cashed out or transferred.' },
  { id: 'referral-missing', category: 'referrals', question: 'My friend signed up but I didn\'t get credits. Why?', answer: 'Credits arrive when your friend makes their first payment, not when they sign up. Referrals that are refunded, charged back or flagged (for example, the same device or a self-referral) don\'t count, and credits for refunded payments are removed. Check the Friends list in Settings > Referrals to see each friend\'s status.' },
  { id: 'referral-leaderboard', category: 'referrals', question: 'What is the referral leaderboard?', answer: 'It ranks people by friends who paid. It resets every month, and an All time view is also available. Blocked and refunded referrals don\'t count.' },
  { id: 'creator-program', category: 'referrals', guideId: 'ref-creator', question: 'What is the creator program?', answer: 'Creators who make content about My Planner earn money instead of credits. By default you earn 10% of everything the people you refer pay, for 12 months from their first payment. Apply in Settings > Creator with your name, where you post and a link to your content.' },
  { id: 'creator-payouts', category: 'referrals', guideId: 'ref-creator', question: 'When are creator earnings paid out?', answer: 'Earnings are held for 30 days, in case a payment is refunded. After that they become payable. Payouts are sent monthly once you have at least $50 ready. Your dashboard shows clicks, sign-ups, earnings and payout history.' },

  // Plans & billing
  { id: 'free-vs-premium', category: 'billing', popular: true, guideId: 'bill-plans', question: 'What is the difference between Free, Premium and Pro?', answer: 'Free ($0): 5 projects, 25 active tasks and notes, 10 tags, 5 templates and up to 8 dashboard widgets.\n\nPremium ($4.99/month or $39.99/year): 15 projects, 100 tasks and notes, file attachments, 14 widgets, CSV export, AI Assistant (20 a day), Smart Alerts, email notifications, custom colours and priority support.\n\nPro ($7.99/month or $64.99/year): 20 projects, unlimited tasks, notes and templates, larger attachments, unlimited widgets, CSV and PDF export, AI Task and Note Builders, analysis and weekly AI summary emails.' },
  { id: 'yearly', category: 'billing', question: 'How much do I save with yearly billing?', answer: 'Yearly plans cost less than paying monthly. Premium is $39.99 a year instead of $59.88, and Pro is $64.99 a year instead of $95.88. That is about a third off. Prices show in your local currency at checkout.' },
  { id: 'codes', category: 'billing', guideId: 'bill-codes', question: 'How do discount codes work?', answer: 'Enter a referral, creator or coupon code in the code box at checkout, or under Settings > Billing > Add a code. You can use one code per purchase. If more than one could apply, the bigger discount wins. Referral and creator codes only work on your first plan purchase.' },
  { id: 'switch-plan', category: 'billing', guideId: 'bill-change', question: 'Can I upgrade or downgrade?', answer: 'Yes, from Settings > Billing > Change plan. Upgrades start straight away and you only pay the difference for the days left, because unused time is credited. Downgrades start at the end of your current period, with nothing charged.' },
  { id: 'cancel', category: 'billing', popular: true, guideId: 'bill-cancel', question: 'How do I cancel?', answer: 'Go to Settings > Billing and choose Cancel plan. You keep your plan until the end of the period you paid for, then move to Free. Changed your mind? Click Keep plan before the end date and it renews as normal.' },
  { id: 'refunds', category: 'billing', guideId: 'bill-cancel', question: 'Can I get a refund?', answer: 'If something is wrong with a payment, contact support within 14 days and we will sort it out. Cancellations and downgrades don\'t refund the current period, but you keep access until it ends.' },
  { id: 'over-limit', category: 'billing', question: 'What happens to my data if I downgrade?', answer: 'Your tasks, notes and projects are kept. If you are over a Free limit (for example more than 25 active tasks), you won\'t be able to add more until you are back under the limit or upgrade again. Paid-only extras, such as extra mascot characters, switch back to the default until you renew.' },
  { id: 'receipts', category: 'billing', question: 'Where are my receipts?', answer: 'Settings > Billing lists every payment with its date, receipt number and any code you used. Your renewal date and price are shown at the top.' },
  { id: 'currency', category: 'billing', question: 'Can I pay in my own currency?', answer: 'Yes. Pick your currency on the Pricing page or at checkout. Prices are converted and rounded to clean amounts.' },

  // Integrations
  { id: 'trello', category: 'integrations', popular: true, guideId: 'int-trello', question: 'How do I import from Trello?', answer: 'Go to Settings > Profile > Integrations and click Connect on the Trello card. Approve access on Trello\'s screen and your cards are imported as tasks. If the sign-in can\'t complete, paste a Trello API token instead.' },
  { id: 'clickup', category: 'integrations', guideId: 'int-clickup', question: 'How do I import from ClickUp?', answer: 'In Settings > Profile > Integrations, connect ClickUp with your account or a personal API token. Then choose a workspace and import everything, or pick the spaces and lists you want. You can also upload a ClickUp CSV or JSON export.\n\nDisconnecting ClickUp keeps every task you already imported.' },
  { id: 'google-calendar', category: 'integrations', guideId: 'cal-google', question: 'How do I connect Google Calendar?', answer: 'Open Settings, find Google Calendar Sync and click Connect Google Calendar. Approve access in Google. Tasks with due dates are then sent to your Google Calendar, and you can import Google events as tasks. Disconnect from the same place at any time.' },
  { id: 'integration-safe', category: 'integrations', question: 'Is it safe to connect other services?', answer: 'Connection tokens are stored encrypted on our servers and are only used to import or sync your data. We never post anything to your Trello, ClickUp or Google account. You can disconnect at any time, and you can revoke access from the other service too.' },

  // Account & security
  { id: '2fa', category: 'account', popular: true, guideId: 'acc-2fa', question: 'How do I turn on two-factor authentication?', answer: 'Go to Settings > Security and switch on Two-factor authentication (email). When you sign in, we email you a 6-digit code to enter. To turn it off, we send a code to confirm it\'s really you.' },
  { id: 'password', category: 'account', question: 'How is my password protected?', answer: 'Passwords are hashed with bcrypt and never stored in plain text. Your session uses secure httpOnly cookies, which page scripts can\'t read. Use a password you don\'t reuse anywhere else.' },
  { id: 'profile', category: 'account', guideId: 'gs-profile', question: 'How do I change my name or email preferences?', answer: 'Settings > Account lets you update your display name and see your plan. Settings > Notifications controls email notifications, overdue alerts, Smart Alerts and how often your mascot nudges you.' },
  { id: 'delete-account', category: 'account', question: 'How do I delete my account?', answer: 'Settings > Account > Delete Account. You\'ll be asked to confirm twice. Deleting removes your tasks, notes, projects you own and your settings permanently. Cancel any paid plan first if you don\'t want it to renew.' },
  { id: 'signout', category: 'account', question: 'How do I sign out on a shared computer?', answer: 'Click Sign Out in Settings > Account. That ends the session in this browser. If you think someone else has access, change your password and turn on two-factor authentication.' },
  { id: 'tickets', category: 'account', question: 'How do I contact support?', answer: 'Open Support and choose Submit to send a suggestion, bug, report or support request. You can follow the conversation and reply in Settings > Tickets. Attach screenshots where they help. You can have one open ticket of each type at a time.' },

  // Organizations
  { id: 'org-family', category: 'organizations', popular: true, guideId: 'org-family', question: 'What is the Family plan?', answer: 'The Family plan gives 5 full Pro seats (1 owner and 4 members) for $14.99 a month. Each member has their own private workspace, with no shared notes or tasks, and the owner manages members from a simple admin view.' },
  { id: 'org-school', category: 'organizations', guideId: 'org-school', question: 'What is the School plan?', answer: 'The School plan gives Pro access to every student and staff member, from 10 to 1,000 seats. The price per seat drops as you add seats. It includes a school dashboard with year groups and classes, admins who manage users, and full data isolation between students.' },
  { id: 'org-join', category: 'organizations', guideId: 'org-family', question: 'How do I join my family or school?', answer: 'Accept the invite your organisation\'s owner or admin sends you, or enter the join code they share on the Organizations page. Your account then gets the organisation\'s plan while you are a member.' },
  { id: 'org-privacy', category: 'organizations', question: 'Can my organisation admin see my tasks and notes?', answer: 'No. Family and School plans keep every member\'s tasks and notes private. Admins manage seats, groups and settings, not your content.' },
  { id: 'org-leave', category: 'organizations', question: 'What happens if I leave an organisation?', answer: 'Your account and content stay yours. You go back to your own plan (Free unless you have one), and plan limits apply again.' },
];

// ─────────────────────────────────────────────────────────────────────────────
// Guides
// ─────────────────────────────────────────────────────────────────────────────

export interface GuideStep { title: string; body: string }
export interface GuideSection { heading: string; body: string }

export interface Guide {
  id: string;
  title: string;
  summary: string;
  minutes: number;
  illustration: IllustrationKey;
  /** Optional screenshot for this guide only (path under public/, e.g. "/support/guides/tasks-managing.png"). Overrides SUPPORT_SCREENSHOTS. */
  image?: string;
  intro: string;
  steps?: GuideStep[];
  sections?: GuideSection[];
  tips?: string[];
  related?: string[];
}

export interface ResourceCategory {
  id: SupportCategoryId;
  label: string;
  guides: Guide[];
}

const G = (cat: SupportCategoryId, guides: Guide[]): ResourceCategory => ({ id: cat, label: categoryById(cat)?.label || cat, guides });

export const RESOURCES: ResourceCategory[] = [
  G('getting-started', [
    {
      id: 'gs-welcome', title: 'Welcome to My Planner', minutes: 3, illustration: 'welcome',
      summary: 'A tour of the layout and what each section is for.',
      intro: 'My Planner combines tasks, notes, projects, a calendar, focus sessions and an AI assistant in one place. Here is what lives where.',
      sections: [
        { heading: 'The sidebar', body: '• Dashboard: your daily overview, built from widgets\n• Tasks: your personal board\n• Projects: shared boards for teams\n• Calendar: everything with a due date\n• Notes: free-form notes with tags\n• AI Chat: your planning assistant\n• Insights: productivity analytics\n• Support: guides, FAQs and tickets\n• Settings: preferences, billing and account' },
        { heading: 'Your mascot and XP', body: 'Finishing tasks, sub-tasks, notes, checklists and focus sessions earns XP. XP raises your level and unlocks mascot outfits, and doing something every day builds a streak.' },
        { heading: 'Search everything', body: 'Press Ctrl+K (Cmd+K on Mac) to search tasks, notes, projects and settings from anywhere.' },
      ],
      tips: ['Replay the tutorial any time from Settings > Appearance > Redo Tutorial.'],
      related: ['gs-first-day', 'gs-dashboard', 'mascot-xp'],
    },
    {
      id: 'gs-first-day', title: 'Your first 10 minutes', minutes: 4, illustration: 'kanban',
      summary: 'Five steps to set up a plan you will actually use.',
      intro: 'Follow these steps once and you will have a working plan, your first XP and a streak started.',
      steps: [
        { title: 'Add a few real tasks', body: 'On the Tasks page, click "+ Add task" in To Do and add three things you need to do this week. Short, specific titles work best.' },
        { title: 'Give one a due date', body: 'Open a task, pick a due date with the date picker and set a priority. It now appears on the Calendar.' },
        { title: 'Break it down', body: 'Add two or three sub-tasks. Each one earns 5 XP when you tick it.' },
        { title: 'Focus for 10 minutes', body: 'Click "Start Deep Focus" inside the task and press play. Sessions of 5 minutes or more earn 1 XP per minute plus a 10 XP bonus.' },
        { title: 'Shape your dashboard', body: 'Open the Dashboard, click Customize Dashboard and add the widgets you want to see every morning.' },
      ],
      tips: ['Do one small thing every day to keep your streak. Even a single sub-task counts.'],
      related: ['tasks-managing', 'focus-start', 'gs-dashboard'],
    },
    {
      id: 'gs-dashboard', title: 'Customising your dashboard', minutes: 3, illustration: 'dashboard',
      summary: 'Add, move and resize widgets to build your daily view.',
      intro: 'The dashboard is a grid of widgets: progress, upcoming tasks, focus time, energy, your mascot and streak, and more.',
      steps: [
        { title: 'Open the editor', body: 'Click Customize Dashboard in the top right of the Dashboard.' },
        { title: 'Add widgets', body: 'Pick widgets from the panel. They drop into the first free space.' },
        { title: 'Arrange and resize', body: 'Drag a widget by its body to move it, and drag its corner to resize it. Smaller widgets show a compact version.' },
        { title: 'Reset if needed', body: 'Reset in the editor restores the default layout.' },
      ],
      sections: [{ heading: 'Widget limits', body: 'Free: up to 8 widgets. Premium: up to 14 and Premium-only widgets. Pro: unlimited, with every widget available.' }],
      related: ['gs-welcome', 'mascot-streaks'],
    },
    {
      id: 'gs-profile', title: 'Setting up your profile and preferences', minutes: 2, illustration: 'security',
      summary: 'Theme, accent colour, fonts, notifications and account details.',
      intro: 'A few minutes in Settings makes the app feel like yours.',
      steps: [
        { title: 'Appearance', body: 'Choose Light, Dark or System theme, pick an accent colour and choose a font. Custom colours and fonts are part of Premium and Pro.' },
        { title: 'Notifications', body: 'Choose which alerts you get, whether emails are sent, and how often your mascot nudges you.' },
        { title: 'Energy levels', body: 'Tell the app when you usually have high and low energy so Smart Schedule can plan around it.' },
        { title: 'Account', body: 'Update your display name and see your current plan.' },
      ],
      related: ['acc-2fa', 'gs-dashboard'],
    },
  ]),
  G('tasks', [
    {
      id: 'tasks-managing', title: 'Creating and managing tasks', minutes: 4, illustration: 'kanban',
      summary: 'Columns, adding, moving and completing tasks on your board.',
      intro: 'Every task lives in a column on your board. The default columns are To Do, In Progress and Done, and you can rename, recolour and add your own.',
      steps: [
        { title: 'Create', body: 'Click "+ Add task" in any column, type a title and press Enter. Set priority, due date and description now or later.' },
        { title: 'Move', body: 'Drag a card to another column to change its status. On a phone, press and hold the card, then drag.' },
        { title: 'Edit', body: 'Click a card to open the full editor with sub-tasks, checklists, labels, attachments and Deep Focus.' },
        { title: 'Complete', body: 'Drag it to Done or tick Completed. You earn 10 XP, and the card is dimmed and pinned at the bottom of the column.' },
      ],
      sections: [{ heading: 'Tidy boards', body: 'Completed tasks are cleared from columns automatically after 5 days. Un-completing a task takes back its XP, so there\'s no way to earn twice.' }],
      tips: ['Switch to List view for sorting and scanning lots of tasks at once.'],
      related: ['tasks-subtasks', 'tasks-priority', 'focus-start'],
    },
    {
      id: 'tasks-subtasks', title: 'Sub-tasks and checklists', minutes: 3, illustration: 'taskDetail',
      summary: 'Break big work into steps, and see what earns XP.',
      intro: 'Large tasks are easier to finish in small pieces. My Planner gives you two tools for that.',
      sections: [
        { heading: 'Sub-tasks', body: 'Open a task and click "Add sub-task". Each sub-task has its own title and checkbox, and the parent card shows a progress bar. Each completed sub-task earns 5 XP.' },
        { heading: 'Checklists', body: 'Click "Add checklist" for an ordered list of steps. Drag items to reorder them. A checklist with at least 3 items earns 10 XP once every item is ticked.' },
        { heading: 'Limits', body: 'Free plans allow up to 20 sub-tasks and 20 checklists per task. XP from checklists and notes shares a 50 XP daily cap.' },
      ],
      related: ['tasks-managing', 'mascot-xp'],
    },
    {
      id: 'tasks-priority', title: 'Priorities, due dates and repeats', minutes: 3, illustration: 'calendar',
      summary: 'Make the important work stand out and come back on time.',
      intro: 'Priorities and dates decide what you see first and when tasks show up on your calendar.',
      steps: [
        { title: 'Set a priority', body: 'Choose Urgent (red), High (orange), Medium (yellow), Low (blue) or None in the task editor.' },
        { title: 'Pick a due date and time', body: 'Use the date picker, and optionally the time picker. Dated tasks appear on the Calendar and trigger overdue alerts.' },
        { title: 'Repeat it', body: 'Set the task to repeat daily, weekly or monthly. Completing it creates the next one automatically.' },
        { title: 'Auto-sort', body: 'Turn on Auto-sort in Settings > Appearance to keep urgent tasks at the top of every column.' },
      ],
      related: ['cal-schedule', 'cal-smart'],
    },
    {
      id: 'tasks-attachments', title: 'Attaching files to tasks', minutes: 2, illustration: 'taskDetail',
      summary: 'Keep documents and images next to the work (Premium and Pro).',
      intro: 'Attach the files you need so everything for a task is in one place.',
      steps: [
        { title: 'Open the task', body: 'Scroll to the Attachments section.' },
        { title: 'Attach', body: 'Click "Attach file" and choose a file. Images show as thumbnails, other files as icons.' },
        { title: 'Download or remove', body: 'Click an attachment to download it, or hover and click delete to remove it.' },
      ],
      sections: [{ heading: 'Limits', body: 'Premium: 15 files and 15 images per task, up to 10 MB each. Pro: 25 of each, up to 25 MB each.' }],
      related: ['bill-plans'],
    },
  ]),
  G('notes', [
    {
      id: 'notes-create', title: 'Creating notes', minutes: 2, illustration: 'notes',
      summary: 'Write, colour and organise notes in a masonry grid.',
      intro: 'Notes are for ideas, meeting notes, study notes and anything that isn\'t a task.',
      steps: [
        { title: 'New note', body: 'On the Notes page, click "New Note" and add a title.' },
        { title: 'Write', body: 'Type your content. Notes save automatically.' },
        { title: 'Colour it', body: 'Pick a background colour to group related notes visually.' },
        { title: 'Delete', body: 'Open the note and click delete, or use the trash icon on the card.' },
      ],
      related: ['notes-tags', 'notes-finish'],
    },
    {
      id: 'notes-finish', title: 'Finishing notes and earning XP', minutes: 2, illustration: 'notes',
      summary: 'Mark notes as finished without losing them.',
      intro: 'When you are done with a note (the essay is drafted or the meeting is written up), mark it finished.',
      steps: [
        { title: 'Open the note', body: 'Click "Mark as finished" in the note toolbar.' },
        { title: 'Earn XP', body: 'The first time a note is finished you get 5 XP. The note stays where it is and is not deleted.' },
        { title: 'Changed your mind?', body: 'Click again to mark it unfinished. Its XP is removed until you finish it again.' },
      ],
      tips: ['Notes and checklists share a 50 XP daily cap by default.'],
      related: ['mascot-xp', 'notes-create'],
    },
    {
      id: 'notes-tags', title: 'Organising with tags', minutes: 2, illustration: 'notes',
      summary: 'Group and filter notes with coloured tags.',
      intro: 'Tags let you slice your notes by subject, project or anything else.',
      steps: [
        { title: 'Add a tag', body: 'Open a note, click "Add tag", then pick an existing tag or type a new name and choose a colour.' },
        { title: 'Filter', body: 'Click a tag in the filter bar at the top of Notes to show only matching notes.' },
        { title: 'Manage', body: 'Rename or delete tags from the Tags panel.' },
      ],
      sections: [{ heading: 'Limits', body: 'Free plans can create up to 10 tags. A note can have several tags.' }],
      related: ['notes-pin'],
    },
    {
      id: 'notes-pin', title: 'Pinning important notes', minutes: 1, illustration: 'notes',
      summary: 'Keep key notes at the top of the grid.',
      intro: 'Pinned notes always sit above the rest.',
      steps: [
        { title: 'Pin', body: 'Click the pin icon on the card or inside the note.' },
        { title: 'Unpin', body: 'Click the pin icon again.' },
      ],
      related: ['notes-tags'],
    },
  ]),
  G('projects', [
    {
      id: 'projects-create', title: 'Creating a project board', minutes: 3, illustration: 'projects',
      summary: 'Set up a shared board for a team, class or household.',
      intro: 'Projects are shared Kanban boards. Everyone in the project sees changes in real time.',
      steps: [
        { title: 'New project', body: 'On the Projects page, click "New Project". Add a name, description and colour.' },
        { title: 'Shape the board', body: 'Rename the default columns or add your own to match your workflow.' },
        { title: 'Add tasks', body: 'Tasks work exactly like on your personal board, including sub-tasks, checklists and Deep Focus.' },
        { title: 'Invite people', body: 'Share the invite code from project settings.' },
      ],
      sections: [{ heading: 'Limits', body: 'Free: 5 projects, 10 members each. Premium: 15 and 15. Pro: 20 and 20.' }],
      related: ['projects-invite', 'projects-columns'],
    },
    {
      id: 'projects-columns', title: 'Managing columns', minutes: 2, illustration: 'kanban',
      summary: 'Add, rename, recolour, reorder and delete columns.',
      intro: 'Columns are the stages your work moves through.',
      steps: [
        { title: 'Add', body: 'Click "+ Add Column" at the right edge of the board and name it.' },
        { title: 'Rename and recolour', body: 'Click the header to rename it. Use the column menu to pick a colour.' },
        { title: 'Reorder', body: 'Drag a column left or right. The order saves automatically.' },
        { title: 'Delete', body: 'Column menu > Delete. This also deletes every task in the column, so move tasks you want to keep first.' },
      ],
      related: ['projects-create'],
    },
    {
      id: 'projects-invite', title: 'Inviting collaborators', minutes: 2, illustration: 'projects',
      summary: 'Share an invite code and manage member roles.',
      intro: 'Bring people into a project in a few seconds.',
      steps: [
        { title: 'Copy the code', body: 'Open project settings and copy the invite code from the Invite section.' },
        { title: 'Share it', body: 'Send the code by message or email.' },
        { title: 'They join', body: 'Your collaborator enters the code under "Join a project" on the Projects page.' },
        { title: 'Manage roles', body: 'New people join as Members (create, edit and move tasks). Owners can change settings and remove members.' },
      ],
      related: ['projects-create', 'org-family'],
    },
  ]),
  G('calendar-ai', [
    {
      id: 'cal-overview', title: 'Using the calendar', minutes: 2, illustration: 'calendar',
      summary: 'Day, week and month views of everything with a date.',
      intro: 'The Calendar shows every dated task as a coloured block.',
      sections: [
        { heading: 'Views', body: 'Switch between Day, Week and Month with the buttons in the top right.' },
        { heading: 'Colours', body: 'Block colours follow priority: red for urgent, orange for high, and so on.' },
        { heading: 'Quick actions', body: 'Click an empty slot to add a time block. Click a block to open the task.' },
      ],
      related: ['cal-schedule', 'cal-smart'],
    },
    {
      id: 'cal-schedule', title: 'Scheduling tasks', minutes: 2, illustration: 'calendar',
      summary: 'Put tasks on the calendar and move them around.',
      intro: 'Any task with a due date shows on the calendar automatically.',
      steps: [
        { title: 'Set a date', body: 'In the task editor, choose a due date and optionally a time.' },
        { title: 'Reschedule', body: 'Drag the block to a new day or time. The due date updates automatically.' },
        { title: 'Repeat', body: 'Set a repeat pattern and the next task appears when you complete this one.' },
      ],
      related: ['tasks-priority', 'cal-google'],
    },
    {
      id: 'cal-smart', title: 'Smart Schedule', minutes: 3, illustration: 'calendar',
      summary: 'Let the app arrange your open tasks into your day.',
      intro: 'Smart Schedule builds a suggested plan for your day from your open tasks.',
      sections: [
        { heading: 'What it considers', body: '• Priority and due dates\n• Estimated task durations\n• Your energy profile (Settings > Energy Levels)\n• Blocks already on your calendar' },
        { heading: 'Using it', body: 'Click Smart Schedule in the Calendar header, review the plan and accept it as it is or adjust it. Anything not scheduled stays in your backlog.' },
      ],
      related: ['ai-chat', 'cal-overview'],
    },
    {
      id: 'ai-chat', title: 'Using the AI assistant', minutes: 3, illustration: 'ai',
      summary: 'Create tasks, plan your week and ask about your workload.',
      intro: 'The AI assistant understands plain language and works directly with your tasks and notes.',
      sections: [
        { heading: 'Things to try', body: '• "Create a task to review the Q3 report by Friday, high priority"\n• "What are my most urgent tasks this week?"\n• "Move the design review to In Progress"\n• "Make me a 30-day study plan for React"' },
        { heading: 'Conversations', body: 'Each chat keeps its context. Rename a chat by hovering its title in the list and clicking the pencil.' },
        { heading: 'Plans', body: 'Premium includes 20 AI messages a day. Pro adds the AI Task and Note Builders, task and note analysis, and weekly AI summary emails.' },
      ],
      related: ['cal-smart', 'bill-plans'],
    },
  ]),
  G('focus', [
    {
      id: 'focus-start', title: 'Running a Deep Focus session', minutes: 3, illustration: 'deepFocus',
      summary: 'Start, pause and finish a distraction-free session.',
      intro: 'Deep Focus clears everything except one task, a timer and your mascot.',
      steps: [
        { title: 'Pick a task', body: 'Open the task you want to work on and click "Start Deep Focus".' },
        { title: 'Start the timer', body: 'Press play. Your mascot settles in with you.' },
        { title: 'Take breaks', body: 'Press pause for a break and resume when you are ready.' },
        { title: 'Finish', body: 'Press stop. The session is saved to Settings > History > Deep Focus.' },
      ],
      sections: [{ heading: 'XP for focus', body: 'Sessions of 5 minutes or more earn 1 XP per focused minute, plus a 10 XP bonus when you finish. Focus XP is capped at 150 a day by default.' }],
      tips: ['Try 25 minutes of focus followed by a 5-minute break, and repeat.', 'Silence notifications on your phone before you start.'],
      related: ['focus-history', 'mascot-xp'],
    },
    {
      id: 'focus-history', title: 'Reviewing your focus history', minutes: 2, illustration: 'dashboard',
      summary: 'See where your focused time went.',
      intro: 'Every session is saved, so you can see your habits over time.',
      steps: [
        { title: 'Open history', body: 'Go to Settings > History > Deep Focus.' },
        { title: 'Read the list', body: 'Each entry shows the task, length and whether the session was completed or partial.' },
        { title: 'See trends', body: 'Add focus widgets to your Dashboard, or open Insights, for totals and patterns.' },
      ],
      related: ['focus-start', 'gs-dashboard'],
    },
  ]),
  G('mascot', [
    {
      id: 'mascot-xp', title: 'XP and levels explained', minutes: 3, illustration: 'mascot',
      summary: 'Exactly what earns XP, the daily caps and how levels grow.',
      intro: 'XP rewards finished work. Here is every source and its default value.',
      sections: [
        { heading: 'What earns XP', body: '• Complete a task: 10 XP\n• Complete a sub-task: 5 XP\n• Finish a note: 5 XP\n• Complete a checklist with 3+ items: 10 XP\n• Deep Focus: 1 XP per minute (5 minutes minimum) + 10 XP bonus' },
        { heading: 'Daily caps', body: 'Notes and checklists together: 50 XP per day. Deep Focus: 150 XP per day. Tasks and sub-tasks have no cap.' },
        { heading: 'Fair play', body: 'Each item can only earn XP once. Undoing it takes the XP back, and redoing it gives them back once.' },
        { heading: 'Levels', body: 'Level 2 needs 50 XP in total, level 3 needs 120, level 5 needs 350, level 10 needs 1,650 and level 20 needs 9,300. Each level unlocks something for your mascot.' },
      ],
      related: ['mascot-streaks', 'mascot-customise'],
    },
    {
      id: 'mascot-streaks', title: 'Streaks and freezes', minutes: 2, illustration: 'streak',
      summary: 'Keep your streak alive, even on a bad day.',
      intro: 'Your streak is the number of days in a row on which you earned any XP.',
      sections: [
        { heading: 'How a day counts', body: 'Earn at least 1 XP during the day in your local time zone. Today doesn\'t break your streak until it\'s over. If you haven\'t done anything yet, your streak shows as at risk.' },
        { heading: 'Freezes', body: 'A freeze covers one missed day automatically. Default allowance per 30 days: Free 1, Premium 2, Pro 4. Two missed days in a row always end the streak.' },
        { heading: 'Best streak', body: 'Your longest run without freezes is saved as your best streak and shown on your profile.' },
      ],
      tips: ['On a busy day, tick off one sub-task. It is enough to keep the streak going.'],
      related: ['mascot-xp'],
    },
    {
      id: 'mascot-customise', title: 'Customising your mascot', minutes: 2, illustration: 'mascot',
      summary: 'Characters, outfits and nudges.',
      intro: 'Your mascot grows with you. Dress it up as you level up.',
      steps: [
        { title: 'Open Settings > Mascot', body: 'See your character, its wardrobe and what each item needs.' },
        { title: 'Pick an outfit', body: 'Hats, tops, bottoms, shoes and accessories unlock at different levels. Most are free, and a few rare ones need Premium.' },
        { title: 'Choose an animal', body: 'Free keeps the red panda. Premium unlocks more animals as you level up. Pro unlocks every animal.' },
        { title: 'Set nudges', body: 'In Settings > Notifications, choose Off, Low (1 a day), Normal (3) or High (6).' },
      ],
      sections: [{ heading: 'If your plan ends', body: 'Items your plan no longer includes go back to the default, and your choices return when you renew.' }],
      related: ['mascot-xp', 'bill-plans'],
    },
  ]),
  G('referrals', [
    {
      id: 'ref-invite', title: 'Inviting friends and earning credits', minutes: 3, illustration: 'referrals',
      summary: 'Share your code, earn credits and redeem free plan time.',
      intro: 'Everyone has a referral code. Friends save money, and you earn plan time.',
      steps: [
        { title: 'Find your code', body: 'Go to Settings > Referrals and copy your code or link. You can change the code to something memorable.' },
        { title: 'Share it', body: 'Friends who use it get 10% off their first paid month.' },
        { title: 'Earn credits', body: 'When a friend pays for the first time, you get 10 credits.' },
        { title: 'Redeem', body: 'On the Rewards tab: 20 credits for 7 days of Premium, 50 for 1 month of Premium, 100 for 1 month of Pro.' },
      ],
      sections: [
        { heading: 'Good to know', body: 'Credits can\'t be cashed out or transferred. Refunded, charged-back or self-referrals don\'t count. If you already pay for a plan, reward days are banked and start when your current period ends.' },
        { heading: 'Leaderboard', body: 'See how you rank by friends who paid, this month or all time.' },
      ],
      related: ['ref-creator', 'bill-codes'],
    },
    {
      id: 'ref-creator', title: 'The creator program', minutes: 3, illustration: 'creator',
      summary: 'Earn 10% of what your audience pays for 12 months.',
      intro: 'If you make videos, posts or blogs about productivity, you can earn real money by recommending My Planner.',
      steps: [
        { title: 'Apply', body: 'Settings > Creator. Enter your name, where you post and a link to your content, then agree to the referral terms.' },
        { title: 'Get approved', body: 'We review applications by hand. Once approved you get a creator code, a link and a creator kit with assets to download.' },
        { title: 'Share', body: 'Your audience gets the friend discount on their first purchase.' },
        { title: 'Get paid', body: 'You earn 10% of what each referred person pays for 12 months from their first payment.' },
      ],
      sections: [{ heading: 'Payouts', body: 'Earnings are held for 30 days in case of refunds, then become payable. Payouts are sent monthly once you have at least $50 ready. Your dashboard shows clicks, sign-ups, earnings and payout history.' }],
      related: ['ref-invite'],
    },
  ]),
  G('billing', [
    {
      id: 'bill-plans', title: 'Choosing a plan', minutes: 4, illustration: 'plans',
      summary: 'Free, Premium and Pro compared, with prices.',
      intro: 'Start free and upgrade when you need more. Yearly billing saves about a third.',
      sections: [
        { heading: 'Free: $0', body: '• 5 projects, 10 members each\n• 25 active tasks and 25 active notes\n• 20 sub-tasks and 20 checklists per task\n• 10 tags, 5 templates\n• Up to 8 dashboard widgets\n• 1 streak freeze per 30 days' },
        { heading: 'Premium: $4.99/month or $39.99/year', body: '• Everything in Free\n• 15 projects, 15 members each\n• 100 active tasks and notes\n• Attachments: 15 files and 15 images per task, 10 MB each\n• 14 widgets, Premium Insights, CSV export\n• AI Assistant (20 a day), Smart Alerts, email notifications\n• Custom colours and fonts, priority support\n• 2 streak freezes per 30 days, more mascot characters' },
        { heading: 'Pro: $7.99/month or $64.99/year', body: '• Everything in Premium\n• 20 projects, 20 members each\n• Unlimited tasks, notes and templates\n• Attachments: 25 of each, 25 MB each\n• Unlimited widgets, CSV and PDF export\n• AI Task and Note Builders, task and note analysis\n• Weekly AI summary emails\n• 4 streak freezes per 30 days, every mascot character' },
      ],
      tips: ['Prices are shown in your local currency at checkout.'],
      related: ['bill-codes', 'bill-change', 'org-family'],
    },
    {
      id: 'bill-codes', title: 'Using discount codes', minutes: 2, illustration: 'codes',
      summary: 'Referral, creator and coupon codes explained.',
      intro: 'Codes take money off your plan. Here is how they combine.',
      steps: [
        { title: 'Enter the code', body: 'Type it in the code box at checkout, or under Settings > Billing > Add a code.' },
        { title: 'Check the price', body: 'The summary shows the discount and the total before you pay.' },
        { title: 'Pay', body: 'The code applies to this purchase.' },
      ],
      sections: [{ heading: 'Rules', body: '• One code per purchase. If more than one could apply, the bigger discount wins.\n• Referral and creator codes only work on your first plan purchase.\n• Some coupon codes only work on certain plans or billing periods. The code box tells you if a code doesn\'t apply.' }],
      related: ['ref-invite', 'bill-plans'],
    },
    {
      id: 'bill-change', title: 'Upgrading, downgrading and switching billing period', minutes: 2, illustration: 'plans',
      summary: 'What you pay when you change plans.',
      intro: 'Change your plan any time from Settings > Billing > Change plan.',
      sections: [
        { heading: 'Upgrades', body: 'Start straight away. Unused time on your current plan is credited, so you only pay the difference.' },
        { heading: 'Downgrades', body: 'Start at the end of your current period. Nothing is charged and nothing is refunded. You keep your current features until then.' },
        { heading: 'Monthly to yearly', body: 'Switching to yearly counts as an upgrade and starts now with credit for unused days. Yearly to monthly takes effect at renewal.' },
      ],
      related: ['bill-cancel', 'bill-plans'],
    },
    {
      id: 'bill-cancel', title: 'Cancelling and refunds', minutes: 2, illustration: 'plans',
      summary: 'Cancel in two clicks and keep what you paid for.',
      intro: 'Cancelling is quick and you never lose time you already paid for.',
      steps: [
        { title: 'Open billing', body: 'Go to Settings > Billing.' },
        { title: 'Cancel', body: 'Click Cancel plan and confirm. Your plan shows "Cancels on" with the end date.' },
        { title: 'Keep using it', body: 'All features stay until the end date, then you move to Free. Your data is kept.' },
        { title: 'Undo', body: 'Click Keep plan before the end date and it renews as normal.' },
      ],
      sections: [{ heading: 'Refunds', body: 'If something went wrong with a payment, submit a support request within 14 days and we will put it right. Cancellations and downgrades don\'t refund the current period.' }],
      related: ['bill-change'],
    },
  ]),
  G('integrations', [
    {
      id: 'int-trello', title: 'Importing from Trello', minutes: 2, illustration: 'integrations',
      summary: 'Bring your Trello cards in as tasks.',
      intro: 'Move from Trello without retyping anything.',
      steps: [
        { title: 'Open integrations', body: 'Go to Settings > Profile > Integrations and find the Trello card.' },
        { title: 'Connect', body: 'Click Connect and approve access on Trello\'s Allow screen.' },
        { title: 'Import', body: 'You come back to My Planner and your cards are imported as tasks. A message tells you how many came across.' },
        { title: 'If sign-in fails', body: 'Paste a Trello API token into the token form shown on the card instead.' },
      ],
      related: ['int-clickup'],
    },
    {
      id: 'int-clickup', title: 'Importing from ClickUp', minutes: 3, illustration: 'integrations',
      summary: 'Connect ClickUp or upload an export file.',
      intro: 'Import a whole ClickUp workspace, or only the lists you want.',
      steps: [
        { title: 'Connect', body: 'In Settings > Profile > Integrations, click Connect on ClickUp and sign in. Alternatively, paste a personal API token.' },
        { title: 'Choose what to import', body: 'Pick a workspace, then import everything or choose specific spaces and lists.' },
        { title: 'Or upload a file', body: 'Drop a ClickUp CSV or JSON export into the file import card and name the project it goes into.' },
        { title: 'Disconnect', body: 'Disconnecting keeps every task you already imported.' },
      ],
      related: ['int-trello'],
    },
    {
      id: 'cal-google', title: 'Connecting Google Calendar', minutes: 2, illustration: 'integrations',
      summary: 'Send dated tasks to Google and import events.',
      intro: 'See your tasks next to your meetings.',
      steps: [
        { title: 'Connect', body: 'In Settings, find Google Calendar Sync and click Connect Google Calendar. Approve access in Google.' },
        { title: 'Send tasks', body: 'Tasks with due dates are sent to your Google Calendar as events.' },
        { title: 'Import events', body: 'Use the import option to bring Google events into My Planner as tasks.' },
        { title: 'Disconnect', body: 'Click Disconnect in the same section at any time.' },
      ],
      related: ['cal-schedule'],
    },
  ]),
  G('account', [
    {
      id: 'acc-2fa', title: 'Securing your account', minutes: 3, illustration: 'security',
      summary: 'Two-factor authentication and good habits.',
      intro: 'Two-factor authentication stops someone from signing in with only your password.',
      steps: [
        { title: 'Open Settings > Security', body: 'Find "Two-factor authentication (email)".' },
        { title: 'Turn it on', body: 'Flip the switch. From now on, signing in needs a 6-digit code we email you.' },
        { title: 'Turning it off', body: 'We email a code to confirm it\'s really you before switching it off.' },
      ],
      sections: [
        { heading: 'How we protect you', body: '• Passwords are hashed with bcrypt and never stored in plain text\n• Sessions use httpOnly cookies that scripts can\'t read\n• Connection tokens for Google, Trello and ClickUp are stored encrypted' },
        { heading: 'Deleting your account', body: 'Settings > Account > Delete Account removes your data permanently after two confirmations. Cancel any paid plan first.' },
      ],
      related: ['gs-profile'],
    },
  ]),
  G('organizations', [
    {
      id: 'org-family', title: 'Setting up a Family plan', minutes: 3, illustration: 'organizations',
      summary: '5 Pro seats for a household, with private workspaces.',
      intro: 'One subscription gives everyone at home Pro, and every member keeps their own private space.',
      steps: [
        { title: 'Buy the plan', body: 'On Pricing, open the Organizations tab and choose Family Plan ($14.99/month). You become the owner.' },
        { title: 'Invite members', body: 'From the Organizations page, invite up to 4 people.' },
        { title: 'Members join', body: 'They accept the invite and get Pro straight away.' },
        { title: 'Manage', body: 'The owner sees a simple admin view of users and settings. No one can see anyone else\'s tasks or notes.' },
      ],
      related: ['org-school', 'bill-plans'],
    },
    {
      id: 'org-school', title: 'Running a School plan', minutes: 4, illustration: 'organizations',
      summary: 'Pro for every student and teacher, organised by year group and class.',
      intro: 'The School plan scales from 10 to 1,000 seats. The more seats, the lower the price per seat.',
      steps: [
        { title: 'Choose seats', body: 'On Pricing > Organizations, set the number of seats with the slider. The total updates as you go.' },
        { title: 'Build your structure', body: 'Create year groups and classes on the Organizations page and pick an icon for each.' },
        { title: 'Add admins', body: 'Make teachers or staff admins of the whole school or of specific groups.' },
        { title: 'Add people', body: 'Invite students and staff. Each gets Pro features.' },
      ],
      sections: [{ heading: 'Privacy', body: 'Student data is fully isolated: no shared notes or tasks, and admins manage seats and groups, not content.' }],
      related: ['org-family'],
    },
  ]),
];

/** Every guide with its category id, in display order. */
export const ALL_GUIDES: Array<Guide & { catId: SupportCategoryId }> = RESOURCES.flatMap(c => c.guides.map(g => ({ ...g, catId: c.id })));

/** Older links used "calendar" and "ai" as category ids. */
const LEGACY_CATEGORY: Record<string, SupportCategoryId> = { calendar: 'calendar-ai', ai: 'calendar-ai' };
export const resolveCategoryId = (id: string | null | undefined): SupportCategoryId | undefined => {
  if (!id) return undefined;
  if (SUPPORT_CATEGORIES.some(c => c.id === id)) return id as SupportCategoryId;
  return LEGACY_CATEGORY[id];
};

export const findGuide = (id: string | null | undefined) => (id ? ALL_GUIDES.find(g => g.id === id) : undefined);

/** Full text of a guide, for search. */
export const guideText = (g: Guide): string => [
  g.title, g.summary, g.intro,
  ...(g.steps || []).flatMap(s => [s.title, s.body]),
  ...(g.sections || []).flatMap(s => [s.heading, s.body]),
  ...(g.tips || []),
].join(' ');

// ─────────────────────────────────────────────────────────────────────────────
// Search
// ─────────────────────────────────────────────────────────────────────────────

export type SupportSearchResult =
  | { kind: 'faq'; item: FaqItem; score: number }
  | { kind: 'guide'; item: Guide & { catId: SupportCategoryId }; score: number };

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

/** Simple ranked search: title hits beat body hits, every word must appear somewhere. */
export function searchSupport(query: string, limit = 30): SupportSearchResult[] {
  const words = norm(query).split(/[^a-z0-9$%.]+/).filter(w => w.length > 1 || /\d/.test(w));
  if (words.length === 0) return [];
  const score = (title: string, body: string, cat: string): number => {
    const t = norm(title);
    const b = norm(body);
    const c = norm(cat);
    let s = 0;
    for (const w of words) {
      const inTitle = t.includes(w);
      const inBody = b.includes(w);
      const inCat = c.includes(w);
      if (!inTitle && !inBody && !inCat) return 0;
      s += (inTitle ? 6 : 0) + (inCat ? 3 : 0) + (inBody ? 1 : 0);
    }
    if (t.includes(norm(query.trim()))) s += 8;
    return s;
  };
  const out: SupportSearchResult[] = [];
  for (const item of FAQS) {
    const s = score(item.question, item.answer, categoryById(item.category)?.label || '');
    if (s > 0) out.push({ kind: 'faq', item, score: s });
  }
  for (const item of ALL_GUIDES) {
    const s = score(item.title, guideText(item), categoryById(item.catId)?.label || '');
    if (s > 0) out.push({ kind: 'guide', item, score: s + 0.5 });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ─────────────────────────────────────────────────────────────────────────────
// What's new and quick links
// ─────────────────────────────────────────────────────────────────────────────

export const WHATS_NEW = [
  {
    date: 'New',
    title: 'A bigger help centre',
    desc: 'Search every FAQ and guide, browse by topic and read illustrated step-by-step articles.',
  },
  {
    date: 'New',
    title: 'Mascot, XP and streaks',
    desc: 'Earn XP for finished work, level up to unlock mascot outfits and keep a daily streak with freezes.',
  },
  {
    date: 'New',
    title: 'Referrals and creators',
    desc: 'Friends get 10% off, you earn credits for free plan time. Creators can earn 10% for 12 months.',
  },
  {
    date: 'Aug 14',
    title: 'Energy Tracker upgrades',
    desc: 'Log your energy in the morning, midday and afternoon. Dashboard widgets now use your real energy logs to recommend tasks for each part of the day.',
  },
  {
    date: 'Aug 10',
    title: 'Custom accent colour',
    desc: 'Pick any accent colour in Settings with the new colour picker. The hex value is fully editable.',
  },
  {
    date: 'Aug 8',
    title: 'Deep Focus history',
    desc: 'Review every focus session with totals in Settings > History > Deep Focus.',
  },
];

export interface QuickLink {
  kind: 'faq' | 'guide';
  faqId?: string;
  catId?: string;
  guideId?: string;
  label: string;
}

export const QUICK_LINKS: QuickLink[] = [
  { kind: 'faq', faqId: 'create-task', label: 'How do I create a task?' },
  { kind: 'faq', faqId: 'xp-how', label: 'How do I earn XP?' },
  { kind: 'faq', faqId: 'free-vs-premium', label: 'Free vs Premium vs Pro' },
  { kind: 'guide', catId: 'referrals', guideId: 'ref-invite', label: 'Invite friends and earn credits' },
  { kind: 'guide', catId: 'integrations', guideId: 'cal-google', label: 'Connect Google Calendar' },
  { kind: 'guide', catId: 'focus', guideId: 'focus-start', label: 'Run a Deep Focus session' },
];

// ─────────────────────────────────────────────────────────────────────────────
// Screenshots
// Real screenshots of the app live in public/support/<key>.png. Each guide and
// topic picks its picture by its illustration key below; a guide can also set
// its own `image`. To swap a picture, drop a new PNG over the file. Keys with
// no entry fall back to the drawn illustration.
// ─────────────────────────────────────────────────────────────────────────────

export const SUPPORT_SCREENSHOTS: Partial<Record<IllustrationKey, string>> = {
  welcome: '/support/dashboard.png',
  dashboard: '/support/dashboard.png',
  kanban: '/support/kanban.png',
  taskDetail: '/support/taskDetail.png',
  notes: '/support/notes.png',
  ai: '/support/ai.png',
  security: '/support/security.png',
  organizations: '/support/organizations.png',
  integrations: '/support/integrations.png',
  // Closest real screen until a dedicated capture exists: project boards use the same board
  // as Tasks, due dates and repeats are set in the task detail panel, and the streak lives on the dashboard.
  projects: '/support/kanban.png',
  calendar: '/support/taskDetail.png',
  streak: '/support/dashboard.png',
  // No screenshot yet (page needs live account data or is being redesigned): deepFocus, mascot,
  // referrals, creator, plans, codes. Add '/support/<key>.png' here when captured.
};

export const guideImage = (g: { image?: string; illustration: IllustrationKey }): string | undefined =>
  g.image || SUPPORT_SCREENSHOTS[g.illustration];
