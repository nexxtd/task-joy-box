export const DEFAULT_TEMPLATE_TAGS = [
  'Work',
  'School',
  'Personal',
  'Study',
  'Planning',
  'Project',
  'Team',
  'Meetings',
  'Health',
  'Finance',
  'Creative',
  'Engineering',
  'Career',
  'Habits',
  'Goals',
  'Home',
  'Travel',
  'Family',
] as const;

export type DefaultTemplateTag = (typeof DEFAULT_TEMPLATE_TAGS)[number];

const VALID_TEMPLATE_TAG_SET = new Set<string>(DEFAULT_TEMPLATE_TAGS);

export function sanitizeTemplateTags(input: unknown): DefaultTemplateTag[] {
  if (!Array.isArray(input)) return [];
  const out: DefaultTemplateTag[] = [];
  for (const raw of input) {
    const val = String(raw || '').trim();
    if (VALID_TEMPLATE_TAG_SET.has(val) && !out.includes(val as DefaultTemplateTag)) {
      out.push(val as DefaultTemplateTag);
    }
  }
  return out;
}

export const DEFAULT_TEMPLATE_CATEGORIES = [
  'Projects',
  'Work',
  'Meetings',
  'Engineering',
  'School',
  'Personal',
  'Habits',
  'Goals',
  'Finance',
  'Creative',
  'Study',
  'Family',
] as const;

export type DefaultTemplateCategory = (typeof DEFAULT_TEMPLATE_CATEGORIES)[number];

/** Icon keys mapped to lucide icons by src/pages/Templates.tsx (TEMPLATE_ICONS). */
export type DefaultTemplateIcon =
  | 'rocket' | 'megaphone' | 'briefcase' | 'code' | 'package' | 'users' | 'mic' | 'clipboard'
  | 'file' | 'chart' | 'graduation' | 'book' | 'target' | 'calendar' | 'sun' | 'home' | 'plane'
  | 'star' | 'wallet' | 'repeat' | 'dumbbell' | 'flame' | 'trophy' | 'pen' | 'utensils'
  | 'bug' | 'heart' | 'lightbulb';

/** Top-level gallery groups shown as tabs on the Templates page. */
export const TEMPLATE_GROUPS = ['School', 'Study', 'Work', 'Personal', 'Family'] as const;
export type TemplateGroup = (typeof TEMPLATE_GROUPS)[number];

export interface DefaultGalleryTemplate {
  id: string;
  kind: 'task' | 'note';
  isDefault: true;
  authorName: string;
  name: string;
  title: string;
  description: string;
  priority: 'urgent' | 'high' | 'medium' | 'low' | 'none';
  duration: number;
  templateTags: DefaultTemplateTag[];
  labels: any[];
  subtasks: Array<{ text: string; durationMinutes: number }>;
  checklists: Array<{ id: string; title: string; items: Array<{ id: string; text: string; done?: boolean }> }>;
  /** Primary gallery shelf. */
  category?: DefaultTemplateCategory;
  /** Icon key, see DefaultTemplateIcon. */
  icon?: DefaultTemplateIcon;
  /** Gallery group tab (School / Study / Work / Personal / Family). */
  group?: TemplateGroup;
  /** One short sentence: what this template is for. */
  summary?: string;
  /** Ready-made board columns suggested for this workflow. */
  columns?: string[];
  /** Example tasks shown in the preview. */
  exampleTasks?: string[];
  /** Example notes shown in the preview. */
  exampleNotes?: string[];
  isPublic: true;
}

const CORE_TEMPLATES: DefaultGalleryTemplate[] = [
  {
    id: 'default-task-weekly-sprint',
    kind: 'task',
    isDefault: true,
    authorName: 'Planora Default',
    name: 'Weekly Sprint Planning',
    title: 'Sprint Kickoff & Weekly Goals — Week [Number]',
    description:
      'Objective:\nAlign the team on sprint capacity, commit top-priority deliverables, and clear dependencies before execution.\n\nAgenda:\n1. Velocity & carry-over audit (what slipped and why)\n2. Sprint goal definition (1-sentence outcome)\n3. Capacity check (PTO, meetings, support rotation)\n4. Owner & due-date assignment per ticket\n\nDefinition of Done:\nAll sprint tickets estimated, assigned, and linked to a milestone.',
    priority: 'high',
    duration: 60,
    templateTags: ['Work', 'Team', 'Planning', 'Project'],
    labels: [
      { id: 'def-lbl-sprint', name: 'Sprint', color: 'blue' },
      { id: 'def-lbl-team', name: 'Team Sync', color: 'purple' },
    ],
    subtasks: [
      { text: 'Review last week completions & triage carry-over items', durationMinutes: 15 },
      { text: 'Verify team capacity, PTO & meeting load for the week', durationMinutes: 10 },
      { text: 'Prioritize top 3 sprint deliverables & write acceptance criteria', durationMinutes: 15 },
      { text: 'Assign owners, estimates, and target due dates on board', durationMinutes: 10 },
      { text: 'Surface blockers & schedule mid-week risk check-in', durationMinutes: 10 },
    ],
    checklists: [
      {
        id: 'def-cl-1',
        title: 'Readiness Checks',
        items: [
          { id: 'def-ci-1', text: 'Board columns cleaned and ordered' },
          { id: 'def-ci-2', text: 'Effort estimates reviewed with team' },
          { id: 'def-ci-3', text: 'Project milestones & target dates aligned' },
          { id: 'def-ci-3b', text: 'Every high-priority task has a clear owner' },
        ],
      },
      {
        id: 'def-cl-1b',
        title: 'Post-Planning Handoff',
        items: [
          { id: 'def-ci-3c', text: 'Sprint summary posted in Project Chat' },
          { id: 'def-ci-3d', text: 'Calendar focus blocks reserved for deep work' },
        ],
      },
    ],
    isPublic: true,
  },
  {
    id: 'default-task-bug-triage',
    kind: 'task',
    isDefault: true,
    authorName: 'Planora Default',
    name: 'Bug Investigation & Fix',
    title: 'Investigate & Fix: [Issue Summary]',
    description:
      'Severity & Impact:\n- Affected users / endpoints:\n- Workaround available?:\n\nSteps to Reproduce:\n1. Environment / browser / version:\n2. Preconditions & test data:\n3. Expected behavior:\n4. Actual behavior / error trace:\n\nRoot Cause Hypothesis & Fix Plan:\n- Suspected module / commit:\n- Backwards compatibility / migration impact:\n- Regression test coverage plan:',
    priority: 'urgent',
    duration: 75,
    templateTags: ['Work', 'Engineering', 'Project'],
    labels: [
      { id: 'def-lbl-bug', name: 'Bugfix', color: 'red' },
      { id: 'def-lbl-eng', name: 'Engineering', color: 'orange' },
    ],
    subtasks: [
      { text: 'Reproduce locally, capture stack trace & network payload', durationMinutes: 15 },
      { text: 'Isolate root cause & check git blame / recent changes', durationMinutes: 15 },
      { text: 'Write failing regression test capturing exact edge case', durationMinutes: 15 },
      { text: 'Implement minimal safe fix & verify edge cases', durationMinutes: 20 },
      { text: 'Run full test suite, build & request peer review', durationMinutes: 10 },
    ],
    checklists: [
      {
        id: 'def-cl-2',
        title: 'PR & Verification Checklist',
        items: [
          { id: 'def-ci-4', text: 'Automated regression unit/integration test added' },
          { id: 'def-ci-5', text: 'Zero TypeScript, build, or lint errors' },
          { id: 'def-ci-5b', text: 'Verified fix against empty/null/permission edge cases' },
          { id: 'def-ci-5c', text: 'No sensitive logs or debug code left behind' },
        ],
      },
      {
        id: 'def-cl-2b',
        title: 'Release & Follow-up',
        items: [
          { id: 'def-ci-5d', text: 'Updated ticket/chat with root cause summary' },
          { id: 'def-ci-5e', text: 'Confirmed issue resolved in staging/production' },
        ],
      },
    ],
    isPublic: true,
  },
  {
    id: 'default-task-assignment',
    kind: 'task',
    isDefault: true,
    authorName: 'Planora Default',
    name: 'Essay & Assignment Tracker',
    title: 'Complete [Course] Assignment — [Topic]',
    description:
      'Assignment Overview:\n- Course & Instructor:\n- Weight (% of final grade):\n- Submission portal & file format (PDF/DOCX/Link):\n\nPrompt & Grading Rubric Breakdown:\n- Core question / thesis statement:\n- Target word count / page limit:\n- Required citation style (APA / MLA / Chicago / IEEE):\n\nKey Sources & Evidence:\n1. [Primary source / textbook chapter]\n2. [Peer-reviewed article]',
    priority: 'high',
    duration: 120,
    templateTags: ['School', 'Study', 'Planning'],
    labels: [
      { id: 'def-lbl-school', name: 'Coursework', color: 'purple' },
      { id: 'def-lbl-writing', name: 'Writing', color: 'blue' },
    ],
    subtasks: [
      { text: 'Dissect prompt, rubric criteria & formulate core thesis', durationMinutes: 20 },
      { text: 'Collect credible sources & organize key quotes/data', durationMinutes: 25 },
      { text: 'Draft structured outline with topic sentences per paragraph', durationMinutes: 15 },
      { text: 'Write complete first draft without over-editing', durationMinutes: 40 },
      { text: 'Revise clarity, verify citations, proofread & export final file', durationMinutes: 20 },
    ],
    checklists: [
      {
        id: 'def-cl-3',
        title: 'Submission Check',
        items: [
          { id: 'def-ci-6', text: 'Every grading rubric criterion explicitly addressed' },
          { id: 'def-ci-7', text: 'In-text citations & bibliography formatted accurately' },
          { id: 'def-ci-7b', text: 'Word count within required bounds' },
          { id: 'def-ci-8', text: 'File named properly and uploaded before deadline' },
        ],
      },
      {
        id: 'def-cl-3b',
        title: 'Quality Polish',
        items: [
          { id: 'def-ci-8b', text: 'Spellcheck & grammar pass completed' },
          { id: 'def-ci-8c', text: 'Submission confirmation receipt saved' },
        ],
      },
    ],
    isPublic: true,
  },
  {
    id: 'default-task-exam-prep',
    kind: 'task',
    isDefault: true,
    authorName: 'Planora Default',
    name: 'Exam Study Session',
    title: 'Exam Prep: [Subject / Chapters]',
    description:
      'Exam Details:\n- Exam Date, Time & Room:\n- Format (MCQ / Free Response / Open Book):\n- Allowed aids (formula sheet, calculator):\n\nHigh-Yield Topics Checklist:\n- Topic A:\n- Topic B:\n- Topic C:\n\nStudy Strategy:\nUse 25m active recall blocks + 5m review breaks. Prioritize weakest topics first.',
    priority: 'high',
    duration: 90,
    templateTags: ['School', 'Study'],
    labels: [
      { id: 'def-lbl-exam', name: 'Exam Prep', color: 'yellow' },
      { id: 'def-lbl-focus', name: 'Deep Focus', color: 'purple' },
    ],
    subtasks: [
      { text: 'Audit syllabus topics & rate confidence (Red / Amber / Green)', durationMinutes: 10 },
      { text: 'Condense weak chapters into 1-page active recall sheet', durationMinutes: 20 },
      { text: 'Run spaced-repetition flashcards on definitions & formulas', durationMinutes: 20 },
      { text: 'Complete timed practice problems without notes', durationMinutes: 25 },
      { text: 'Grade mistakes & log error patterns to re-test tomorrow', durationMinutes: 15 },
    ],
    checklists: [
      {
        id: 'def-cl-exam-1',
        title: 'Active Recall Readiness',
        items: [
          { id: 'def-ci-ex1', text: 'Completed at least one timed past paper / mock quiz' },
          { id: 'def-ci-ex2', text: 'All "Red" confidence concepts practiced again' },
          { id: 'def-ci-ex3', text: 'Key formulas memorized or verified on cheat sheet' },
        ],
      },
      {
        id: 'def-cl-exam-2',
        title: 'Exam Day Prep',
        items: [
          { id: 'def-ci-ex4', text: 'Bag packed (ID, pens, charged device, calculator)' },
          { id: 'def-ci-ex5', text: '8 hours sleep target scheduled night before' },
        ],
      },
    ],
    isPublic: true,
  },
  {
    id: 'default-task-budget-checkin',
    kind: 'task',
    isDefault: true,
    authorName: 'Planora Default',
    name: 'Monthly Budget Review',
    title: 'Monthly Finance & Bills Check-in — [Month]',
    description:
      'Monthly Snapshot:\n- Net Monthly Income:\n- Fixed Costs (Rent, Utilities, Debt):\n- Variable Spend Target (Groceries, Dining, Fun):\n- Savings / Investing Goal:\n\nReview Focus:\nReconcile checking & credit card statements, catch creeping subscriptions, and automate savings transfers first.',
    priority: 'medium',
    duration: 45,
    templateTags: ['Finance', 'Personal', 'Planning'],
    labels: [
      { id: 'def-lbl-fin', name: 'Finance', color: 'green' },
      { id: 'def-lbl-routine', name: 'Monthly Routine', color: 'blue' },
    ],
    subtasks: [
      { text: 'Download checking & card statements and categorize expenses', durationMinutes: 15 },
      { text: 'Verify upcoming bills & audit unused subscriptions to cancel', durationMinutes: 10 },
      { text: 'Compare actual spending vs category budgets & note variances', durationMinutes: 10 },
      { text: 'Execute savings / investment transfer & update net worth log', durationMinutes: 10 },
    ],
    checklists: [
      {
        id: 'def-cl-fin-1',
        title: 'Monthly Financial Hygiene',
        items: [
          { id: 'def-ci-fin1', text: 'All credit cards paid on time (zero late fees)' },
          { id: 'def-ci-fin2', text: 'Emergency fund balance verified' },
          { id: 'def-ci-fin3', text: 'Recurring charges audited' },
          { id: 'def-ci-fin4', text: 'Receipts archived for tax/reimbursement' },
        ],
      },
    ],
    isPublic: true,
  },
  {
    id: 'default-task-workout',
    kind: 'task',
    isDefault: true,
    authorName: 'Planora Default',
    name: 'Weekly Health Reset',
    title: 'Weekly Health, Training & Meal Prep Plan',
    description:
      'Weekly Wellness Targets:\n- Strength / Cardio Sessions Planned:\n- Daily Steps / Mobility Goal:\n- Sleep Window Target (e.g. 23:00–07:00):\n- Hydration Baseline (Liters/day):\n\nNutrition Plan:\n- Breakfasts:\n- High-protein lunches:\n- Quick dinners:',
    priority: 'medium',
    duration: 60,
    templateTags: ['Health', 'Personal', 'Planning'],
    labels: [
      { id: 'def-lbl-health', name: 'Wellness', color: 'green' },
      { id: 'def-lbl-reset', name: 'Weekly Reset', color: 'pink' },
    ],
    subtasks: [
      { text: 'Schedule 3–5 workout sessions directly on calendar', durationMinutes: 10 },
      { text: 'Plan 3 repeatable balanced meals & batch-cook proteins/grains', durationMinutes: 20 },
      { text: 'Build categorized grocery list (produce, protein, pantry)', durationMinutes: 15 },
      { text: 'Restock water bottles, supplements & prep workout gear', durationMinutes: 15 },
    ],
    checklists: [
      {
        id: 'def-cl-health-1',
        title: 'Sunday Reset Checklist',
        items: [
          { id: 'def-ci-hl1', text: 'Fridge cleared of expired food' },
          { id: 'def-ci-hl2', text: 'Groceries delivered / shopped' },
          { id: 'def-ci-hl3', text: 'Prepped grab-and-go lunches for Mon–Wed' },
          { id: 'def-ci-hl4', text: 'Sleep alarms & bedtime wind-down set' },
        ],
      },
    ],
    isPublic: true,
  },
  {
    id: 'default-note-meeting',
    kind: 'note',
    isDefault: true,
    authorName: 'Planora Default',
    name: 'Meeting Notes & Action Items',
    title: 'Meeting Notes — [Topic / Date]',
    description:
      'Meeting Details:\n- Date & Time:\n- Facilitator:\n- Attendees:\n- Context / Pre-read Link:\n\nAgenda:\n1. Check-in & status updates\n2. Core discussion / trade-offs\n3. Decisions & owners\n\nDiscussion Notes:\n- \n\nKey Decisions Made:\n- [Decision] Rationale & impact\n\nAction Items:\n- [Owner] Specific deliverable — Due [Date]',
    priority: 'medium',
    duration: 45,
    templateTags: ['Work', 'Meetings', 'Team'],
    labels: [
      { id: 'def-lbl-meeting', name: 'Meeting', color: 'blue' },
      { id: 'def-lbl-actions', name: 'Action Items', color: 'orange' },
    ],
    subtasks: [],
    checklists: [
      {
        id: 'def-ncl-1',
        title: 'Post-Meeting Follow-ups',
        items: [
          { id: 'def-nci-1', text: 'Share concise summary & decisions in Project Chat' },
          { id: 'def-nci-2', text: 'Convert every action item into an assigned task with due date' },
          { id: 'def-nci-2b', text: 'Confirm date & owner for follow-up review if needed' },
        ],
      },
    ],
    isPublic: true,
  },
  {
    id: 'default-note-cornell',
    kind: 'note',
    isDefault: true,
    authorName: 'Planora Default',
    name: 'Cornell Lecture Notes',
    title: 'Lecture: [Course — Topic]',
    description:
      'Metadata:\n- Course / Professor:\n- Date / Reading Assignment:\n- Core Learning Objective:\n\nCues, Vocabulary & Exam Questions:\n- Q1: Why / how does [concept] work?\n- Key Term 1:\n- Key Term 2:\n\nMain Class Notes:\n- Main idea 1 (examples & diagrams):\n- Main idea 2 (formulas / edge cases):\n- Professor emphasis / hints:\n\n2-Sentence Synthesis Summary:\nIn your own words, what is the big takeaway from today\'s lecture?\n\nUnanswered Questions to Review:\n- ',
    priority: 'medium',
    duration: 55,
    templateTags: ['School', 'Study'],
    labels: [
      { id: 'def-lbl-lecture', name: 'Lecture Notes', color: 'purple' },
      { id: 'def-lbl-study', name: 'Study', color: 'yellow' },
    ],
    subtasks: [],
    checklists: [
      {
        id: 'def-ncl-2',
        title: '24-Hour Spaced Review',
        items: [
          { id: 'def-nci-3', text: 'Highlight key terms & add cue questions within 24h' },
          { id: 'def-nci-4', text: 'Write 2-sentence summary without looking at notes' },
          { id: 'def-nci-4b', text: 'Add difficult concepts to Exam Study flashcards' },
        ],
      },
    ],
    isPublic: true,
  },
  {
    id: 'default-note-project-brief',
    kind: 'note',
    isDefault: true,
    authorName: 'Planora Default',
    name: 'Project Brief & Spec',
    title: 'Project Brief: [Project Name]',
    description:
      'Problem Statement & Why Now:\nWhat user or business pain are we solving, and why does it matter right now?\n\nTarget Users & Outcome:\n- Primary persona:\n- Desired outcome:\n\nScope (In vs Out):\n- In Scope (Must-have v1):\n- Out of Scope (Explicit non-goals for v1):\n\nArchitecture / Technical Approach:\n- Key components / APIs / data model changes:\n- Constraints & assumptions:\n\nSuccess Metrics & KPIs:\n- Quantitative metric 1:\n- Qualitative signal:\n\nMilestones, Timeline & Top Risks:\n- Milestone 1 (Target date):\n- Risk & mitigation plan:',
    priority: 'high',
    duration: 60,
    templateTags: ['Work', 'Project', 'Planning', 'Engineering'],
    labels: [
      { id: 'def-lbl-spec', name: 'Project Spec', color: 'blue' },
      { id: 'def-lbl-plan', name: 'Planning', color: 'purple' },
    ],
    subtasks: [],
    checklists: [
      {
        id: 'def-ncl-3',
        title: 'Brief Sign-off & Kickoff',
        items: [
          { id: 'def-nci-5', text: 'Stakeholder & engineering review completed' },
          { id: 'def-nci-6', text: 'Milestones & deadlines created in Project Milestones tab' },
          { id: 'def-nci-6b', text: 'Risks & edge cases documented with owners' },
        ],
      },
    ],
    isPublic: true,
  },
  {
    id: 'default-note-creative-brainstorm',
    kind: 'note',
    isDefault: true,
    authorName: 'Planora Default',
    name: 'Creative Brainstorm Canvas',
    title: 'Idea Scratchpad: [Theme / Concept]',
    description:
      'Core Spark / Inspiration:\nWhat caught your attention or sparked this idea?\n\nTarget Mood, Style & Audience:\n- Tone / vibe:\n- References (links, books, visuals):\n\nWild Ideas (No Self-Filtering Yet):\n1. Bold / weird angle:\n2. Minimal / clean angle:\n3. Remix / mashup angle:\n4. Contrarian angle:\n\nShortlist & Selection Criteria:\n- Most exciting idea & why:\n- Biggest constraint / resource needed:\n\nNext 30-Minute Prototype Experiment:\nWhat is the smallest clickable/sketchable version you can test today?',
    priority: 'low',
    duration: 35,
    templateTags: ['Creative', 'Personal', 'Planning'],
    labels: [
      { id: 'def-lbl-creative', name: 'Creative', color: 'pink' },
      { id: 'def-lbl-ideas', name: 'Brainstorm', color: 'yellow' },
    ],
    subtasks: [],
    checklists: [
      {
        id: 'def-ncl-4',
        title: 'From Spark to Prototype',
        items: [
          { id: 'def-nci-7', text: 'Collected 3+ reference links or visual inspirations' },
          { id: 'def-nci-8', text: 'Picked top 1 concept to prototype first' },
          { id: 'def-nci-9', text: 'Created starter task on board for the first experiment' },
        ],
      },
    ],
    isPublic: true,
  },
];


// ---------------------------------------------------------------------------
// Expanded default gallery. Every template follows the same shape:
//   name      -> "<Noun phrase>" (Title Case, no emoji)
//   title     -> the item title with [placeholders] to fill in
//   category  -> one primary shelf in the gallery
//   icon      -> lucide icon key rendered by the Templates page
//   tags      -> 2-4 entries from DEFAULT_TEMPLATE_TAGS
// Habit / goal / project templates are task or note templates designed for
// that purpose (the gallery applies templates to tasks and notes).
// ---------------------------------------------------------------------------

interface TemplateSeed {
  id: string;
  kind: 'task' | 'note';
  name: string;
  title: string;
  category: DefaultTemplateCategory;
  icon: DefaultTemplateIcon;
  body: string[];
  priority: DefaultGalleryTemplate['priority'];
  duration: number;
  tags: DefaultTemplateTag[];
  labels?: Array<[name: string, color: string]>;
  subtasks?: Array<[text: string, minutes: number]>;
  checklists?: Array<{ title: string; items: string[] }>;
  summary?: string;
  columns?: string[];
  exampleTasks?: string[];
  exampleNotes?: string[];
}

function seed(s: TemplateSeed): DefaultGalleryTemplate {
  return {
    id: s.id,
    kind: s.kind,
    isDefault: true,
    authorName: 'Planora Default',
    name: s.name,
    title: s.title,
    description: s.body.join('\n'),
    priority: s.priority,
    duration: s.duration,
    templateTags: s.tags,
    category: s.category,
    icon: s.icon,
    labels: (s.labels || []).map(([name, color], i) => ({ id: s.id + '-lbl-' + i, name, color })),
    subtasks: (s.subtasks || []).map(([text, durationMinutes]) => ({ text, durationMinutes })),
    checklists: (s.checklists || []).map((cl, i) => ({
      id: s.id + '-cl-' + i,
      title: cl.title,
      items: cl.items.map((text, j) => ({ id: s.id + '-ci-' + i + '-' + j, text })),
    })),
    ...(s.summary ? { summary: s.summary } : {}),
    ...(s.columns ? { columns: s.columns } : {}),
    ...(s.exampleTasks ? { exampleTasks: s.exampleTasks } : {}),
    ...(s.exampleNotes ? { exampleNotes: s.exampleNotes } : {}),
    isPublic: true,
  };
}

const EXTRA_TEMPLATES: DefaultGalleryTemplate[] = [
  // ---- Projects -----------------------------------------------------------
  seed({
    id: 'default-task-project-kickoff', kind: 'task', category: 'Projects', icon: 'rocket',
    name: 'Project Kickoff', title: 'Kickoff: [Project Name]',
    body: [
      'Goal:', 'One sentence describing the outcome this project must deliver.', '',
      'Stakeholders:', '- Sponsor:', '- Project lead:', '- Core team:', '',
      'Scope:', '- In scope:', '- Out of scope:', '',
      'Key dates:', '- Kickoff:', '- First milestone:', '- Target launch:', '',
      'Risks & assumptions:', '- ',
    ],
    priority: 'high', duration: 90, tags: ['Project', 'Team', 'Planning', 'Work'],
    labels: [['Kickoff', 'blue'], ['Project', 'purple']],
    subtasks: [
      ['Write the one-sentence project goal and success metric', 15],
      ['Confirm stakeholders, roles and decision owner (RACI)', 15],
      ['Draft scope: must-haves, nice-to-haves, explicit non-goals', 20],
      ['Create milestones with target dates in the project', 15],
      ['Set up the project board columns and invite members', 10],
      ['Schedule the kickoff meeting and recurring check-ins', 15],
    ],
    checklists: [
      { title: 'Kickoff Ready', items: ['Goal and success metric agreed', 'Every milestone has an owner', 'Communication channel created (Project Chat)', 'Risks logged with mitigation owners'] },
      { title: 'After Kickoff', items: ['Kickoff notes shared with the team', 'First sprint or week planned', 'Stakeholder update cadence confirmed'] },
    ],
  }),
  seed({
    id: 'default-task-product-launch', kind: 'task', category: 'Projects', icon: 'megaphone',
    name: 'Product Launch Checklist', title: 'Launch: [Product / Feature]',
    body: [
      'Launch summary:', '- What ships:', '- Who it is for:', '- Launch date:', '',
      'Positioning:', 'The one benefit users should remember.', '',
      'Channels:', '- In-app announcement', '- Email / newsletter', '- Social posts', '- Docs & changelog', '',
      'Rollback plan:', 'How we turn it off quickly if something goes wrong.',
    ],
    priority: 'urgent', duration: 120, tags: ['Project', 'Work', 'Team', 'Planning'],
    labels: [['Launch', 'red'], ['Marketing', 'pink']],
    subtasks: [
      ['Freeze scope and confirm the go / no-go owner', 10],
      ['QA pass on staging, including mobile and dark mode', 30],
      ['Write release notes and update help docs', 25],
      ['Prepare announcement copy and visuals', 25],
      ['Enable feature flag / deploy to production', 15],
      ['Monitor errors and feedback for the first 24 hours', 15],
    ],
    checklists: [
      { title: 'Go / No-Go', items: ['No open blocker bugs', 'Analytics events verified', 'Support team briefed', 'Rollback steps tested'] },
      { title: 'Post-Launch', items: ['Announcement published on every channel', 'Day-1 metrics reviewed', 'Follow-up fixes ticketed'] },
    ],
  }),
  seed({
    id: 'default-task-client-onboarding', kind: 'task', category: 'Work', icon: 'briefcase',
    name: 'Client Onboarding', title: 'Onboard: [Client Name]',
    body: [
      'Purpose: give every new client a confident, organized first month so expectations, access and communication are settled before real work begins.', '',
      'Client:', '- Company:', '- Main contact:', '- Contract start:', '',
      'Goals for the first 30 days:', '1. ', '2. ', '',
      'Access & assets needed:', '- ', '',
      'Communication cadence:', 'Weekly status every [day] via [channel].',
    ],
    priority: 'high', duration: 60, tags: ['Work', 'Team', 'Project'],
    labels: [['Client', 'teal'], ['Onboarding', 'blue']],
    subtasks: [
      ['Send welcome email with timeline and next steps', 10],
      ['Collect logins, brand assets and briefs', 15],
      ['Hold kickoff call and confirm success criteria', 30],
      ['Create the client project and invite their contacts', 10],
      ['Schedule the first weekly status update', 5],
    ],
    checklists: [
      { title: 'Paperwork', items: ['Contract signed', 'Invoice / billing details set up', 'NDA on file if required'] },
      { title: 'First Week', items: ['Kickoff notes shared', 'First deliverable scheduled', 'Escalation contact agreed'] },
    ],
  }),
  // ---- Engineering ----------------------------------------------------------
  seed({
    id: 'default-task-code-review', kind: 'task', category: 'Engineering', icon: 'code',
    name: 'Code Review', title: 'Review PR: [#Number — Title]',
    body: [
      'Context:', '- Linked issue:', '- What the change is meant to do:', '',
      'Review focus:', '- Correctness and edge cases', '- Readability and naming', '- Tests and coverage', '- Security and performance', '',
      'Feedback summary:', '- Must fix:', '- Suggestions:', '- Praise:',
    ],
    priority: 'medium', duration: 45, tags: ['Engineering', 'Work', 'Team'],
    labels: [['Code Review', 'orange'], ['Engineering', 'blue']],
    subtasks: [
      ['Read the linked issue and PR description', 5],
      ['Pull the branch and run it locally', 10],
      ['Review the diff file by file and leave comments', 20],
      ['Check tests cover the new behavior and edge cases', 5],
      ['Approve or request changes with a clear summary', 5],
    ],
    checklists: [
      { title: 'Review Checklist', items: ['No secrets or debug logs committed', 'Errors handled and surfaced to the user', 'Types are precise (no needless any)', 'Accessibility considered for UI changes'] },
    ],
  }),
  seed({
    id: 'default-task-release', kind: 'task', category: 'Engineering', icon: 'package',
    name: 'Release & Deployment', title: 'Release v[X.Y.Z]',
    body: [
      'Purpose: ship a new version predictably, with a tested rollback path, clear communication and no surprises for users or the support team.', '',
      'Release scope:', '- Features:', '- Fixes:', '- Migrations:', '',
      'Deployment window:', '[Date / time, timezone]', '',
      'Rollback plan:', '- Previous version tag:', '- Data migration reversible?:',
    ],
    priority: 'high', duration: 60, tags: ['Engineering', 'Project', 'Work'],
    labels: [['Release', 'green'], ['DevOps', 'purple']],
    subtasks: [
      ['Merge release branch and tag the version', 10],
      ['Run full test suite and production build', 15],
      ['Back up the database before migrations', 10],
      ['Deploy and run smoke tests on key flows', 15],
      ['Publish the changelog and notify the team', 10],
    ],
    checklists: [
      { title: 'Pre-Deploy', items: ['CI green on main', 'Environment variables reviewed', 'Migrations tested on a staging copy'] },
      { title: 'Post-Deploy', items: ['Error rate normal for 1 hour', 'Changelog published', 'Release retro scheduled if issues occurred'] },
    ],
  }),
  // ---- Meetings / notes -----------------------------------------------------
  seed({
    id: 'default-note-one-on-one', kind: 'note', category: 'Meetings', icon: 'users',
    name: 'One-on-One Notes', title: '1:1 — [Name] — [Date]',
    body: [
      'Check-in:', 'How are you feeling about work this week (1-5)?', '',
      'Their topics:', '- ', '',
      'My topics:', '- ', '',
      'Wins since last time:', '- ', '',
      'Blockers & support needed:', '- ', '',
      'Growth & career:', 'Progress on the current development goal.', '',
      'Action items:', '- [Owner] Action — Due [Date]',
    ],
    priority: 'medium', duration: 30, tags: ['Meetings', 'Work', 'Team'],
    labels: [['1:1', 'purple'], ['Meeting', 'blue']],
    checklists: [
      { title: 'Follow-ups', items: ['Action items turned into tasks', 'Next 1:1 date confirmed', 'Feedback given or requested'] },
    ],
  }),
  seed({
    id: 'default-note-standup', kind: 'note', category: 'Meetings', icon: 'mic',
    name: 'Daily Standup Notes', title: 'Standup — [Date]',
    body: [
      'Purpose: a 15-minute sync where each person shares progress, today plan and blockers. Keep discussion short and move deep topics to the parking lot.', '',
      'Yesterday:', '- ', '',
      'Today:', '- ', '',
      'Blockers:', '- ', '',
      'Team notes / parking lot:', '- ',
    ],
    priority: 'low', duration: 15, tags: ['Meetings', 'Team', 'Work'],
    labels: [['Team', 'purple'], ['Standup', 'blue']],
    checklists: [
      { title: 'After Standup', items: ['Notes shared with anyone who missed standup', 'Blockers assigned an owner', 'Parking-lot topics scheduled'] },
    ],
  }),
  seed({
    id: 'default-note-retrospective', kind: 'note', category: 'Meetings', icon: 'clipboard',
    name: 'Sprint Retrospective', title: 'Retro — Sprint [Number]',
    body: [
      'Purpose: look back on the sprint as a team, celebrate what worked and agree on a small number of concrete improvements for next time.', '',
      'Sprint goal & result:', 'Did we meet the goal? Why / why not?', '',
      'What went well:', '- ', '',
      'What did not go well:', '- ', '',
      'What we will try next sprint:', '- ', '',
      'Shout-outs:', '- ',
    ],
    priority: 'medium', duration: 45, tags: ['Meetings', 'Team', 'Engineering'],
    labels: [['Retro', 'teal'], ['Team', 'purple']],
    checklists: [
      { title: 'Retro Outcomes', items: ['Max 3 improvement actions chosen', 'Each action has an owner', 'Last retro actions reviewed'] },
    ],
  }),
  seed({
    id: 'default-note-decision-log', kind: 'note', category: 'Work', icon: 'file',
    name: 'Decision Record', title: 'Decision: [Short Title]',
    body: [
      'Status: Proposed / Accepted / Superseded', 'Date:', 'Decision owner:', '',
      'Context:', 'What problem or question forced a decision?', '',
      'Options considered:', '1. Option A — pros / cons', '2. Option B — pros / cons', '3. Do nothing — pros / cons', '',
      'Decision:', 'What we chose and why.', '',
      'Consequences:', 'What becomes easier, harder, or needs follow-up.',
    ],
    priority: 'medium', duration: 30, tags: ['Work', 'Project', 'Engineering'],
    labels: [['Architecture', 'purple'], ['Decision', 'orange']],
    checklists: [
      { title: 'Before Accepting', items: ['Affected teams consulted', 'Reversibility assessed', 'Follow-up tasks created'] },
    ],
  }),
  seed({
    id: 'default-note-project-postmortem', kind: 'note', category: 'Projects', icon: 'chart',
    name: 'Project Post-Mortem', title: 'Post-Mortem: [Project / Incident]',
    body: [
      'Summary:', 'What happened, in two or three sentences.', '',
      'Timeline:', '- [Time] Event', '',
      'Impact:', '- Users affected:', '- Duration:', '- Business impact:', '',
      'Root causes:', '- ', '',
      'What went well:', '- ', '',
      'Action items:', '- [Owner] Preventive action — Due [Date]',
    ],
    priority: 'high', duration: 60, tags: ['Project', 'Team', 'Engineering'],
    labels: [['Post-Mortem', 'red'], ['Learning', 'yellow']],
    checklists: [
      { title: 'Blameless Review', items: ['Focus on systems, not people', 'Every root cause has an action', 'Findings shared with stakeholders'] },
    ],
  }),
  // ---- School ----------------------------------------------------------------
  seed({
    id: 'default-task-group-project', kind: 'task', category: 'School', icon: 'graduation',
    name: 'Group Project Plan', title: 'Group Project: [Course — Topic]',
    body: [
      'Purpose: keep a group assignment on track by agreeing on roles, internal deadlines and one shared place for drafts from the very first meeting.', '',
      'Assignment brief:', '- Due date:', '- Grading rubric link:', '',
      'Team & roles:', '- Coordinator:', '- Research:', '- Writing:', '- Presentation:', '',
      'Internal deadlines:', '- Research done:', '- First draft:', '- Final review:',
    ],
    priority: 'high', duration: 60, tags: ['School', 'Team', 'Study', 'Project'],
    labels: [['Group Work', 'blue'], ['School', 'purple']],
    subtasks: [
      ['Read the brief and rubric together', 15],
      ['Split the work and assign roles', 10],
      ['Set internal deadlines a few days before the real one', 10],
      ['Create a shared doc / project for drafts', 10],
      ['Book a final rehearsal or review session', 15],
    ],
    checklists: [
      { title: 'Before Submitting', items: ['Every rubric item covered', 'Sources cited consistently', 'Everyone reviewed the final version', 'File named and formatted as required'] },
    ],
  }),
  seed({
    id: 'default-note-research', kind: 'note', category: 'School', icon: 'book',
    name: 'Research Notes', title: 'Research: [Question / Topic]',
    body: [
      'Purpose: capture sources, findings and open questions in one place so your conclusion is traceable and easy to turn into an essay or report.', '',
      'Research question:', '', 'Why it matters:', '',
      'Sources:', '1. [Author, Year] — key finding', '2. ', '',
      'Key findings:', '- ', '',
      'Contradictions / open questions:', '- ', '',
      'My conclusion so far:', '',
    ],
    priority: 'medium', duration: 60, tags: ['Study', 'School', 'Work'],
    labels: [['Study', 'yellow'], ['Research', 'teal']],
    checklists: [
      { title: 'Source Quality', items: ['At least 3 independent sources', 'Publication dates checked', 'Quotes saved with page numbers'] },
    ],
  }),
  seed({
    id: 'default-note-book-notes', kind: 'note', category: 'Personal', icon: 'book',
    name: 'Book Notes', title: 'Book: [Title] by [Author]',
    body: [
      'Purpose: remember what you read by writing the big idea, best quotes and one concrete way to apply it while the book is still fresh.', '',
      'Why I picked it:', '', 'Big idea in one sentence:', '',
      'Key takeaways:', '1. ', '2. ', '3. ', '',
      'Favorite quotes:', '- "..." (p. )', '',
      'How I will apply it:', '- ', '',
      'Rating: /5',
    ],
    priority: 'low', duration: 30, tags: ['Personal', 'Study', 'Creative'],
    labels: [['Learning', 'teal'], ['Reading', 'yellow']],
    checklists: [
      { title: 'After Finishing', items: ['Summary written from memory', 'One idea turned into a task or habit', 'Recommended to someone who would enjoy it'] },
    ],
  }),
  // ---- Career ----------------------------------------------------------------
  seed({
    id: 'default-task-job-application', kind: 'task', category: 'Work', icon: 'briefcase',
    name: 'Job Application', title: 'Apply: [Role] at [Company]',
    body: [
      'Purpose: send a tailored, high-quality application instead of a generic one, and make sure nothing is forgotten before and after you apply.', '',
      'Role:', '- Link to posting:', '- Location / remote:', '- Salary range:', '',
      'Why this company:', '', 'Matching experience:', '- ', '',
      'Contacts / referrals:', '- ',
    ],
    priority: 'high', duration: 90, tags: ['Career', 'Personal', 'Planning'],
    labels: [['Career', 'blue'], ['Job Search', 'green']],
    subtasks: [
      ['Research the company, product and recent news', 20],
      ['Tailor the resume to the job description keywords', 25],
      ['Write a specific cover letter or intro note', 25],
      ['Ask for a referral if you know someone there', 10],
      ['Submit and set a follow-up reminder for 1 week', 10],
    ],
    checklists: [
      { title: 'Before Sending', items: ['Resume exported as PDF', 'Company name spelled correctly everywhere', 'Portfolio / LinkedIn links work'] },
    ],
  }),
  seed({
    id: 'default-task-interview-prep', kind: 'task', category: 'Work', icon: 'target',
    name: 'Interview Preparation', title: 'Interview Prep: [Company — Round]',
    body: [
      'Purpose: walk into the interview prepared with strong stories, smart questions and zero logistics stress, then follow up professionally.', '',
      'Interview details:', '- Date & time:', '- Format / interviewers:', '',
      'My 3 key stories (STAR):', '1. ', '2. ', '3. ', '',
      'Questions to ask them:', '- ', '',
      'Logistics:', 'Link / address, what to bring.',
    ],
    priority: 'high', duration: 75, tags: ['Career', 'Personal', 'Study'],
    labels: [['Interview', 'purple'], ['Job Search', 'green']],
    subtasks: [
      ['Re-read the job description and map it to your experience', 15],
      ['Prepare 3 STAR stories with measurable results', 20],
      ['Practice answers out loud or with a friend', 20],
      ['Prepare 3 thoughtful questions for the interviewer', 10],
      ['Test camera / route and lay out what to wear', 10],
    ],
    checklists: [
      { title: 'After the Interview', items: ['Thank-you note sent within 24 hours', 'Notes on questions asked saved', 'Follow-up date added to calendar'] },
    ],
  }),
  // ---- Personal & home -------------------------------------------------------
  seed({
    id: 'default-task-weekly-review', kind: 'task', category: 'Personal', icon: 'calendar',
    name: 'Weekly Review', title: 'Weekly Review — Week of [Date]',
    body: [
      'Purpose: a weekly 45-minute reset to close open loops, celebrate progress and choose what really matters next week before Monday arrives.', '',
      'Wins this week:', '- ', '',
      'What slipped and why:', '- ', '',
      'Top 3 priorities for next week:', '1. ', '2. ', '3. ', '',
      'Energy check:', 'What gave energy? What drained it?',
    ],
    priority: 'medium', duration: 45, tags: ['Planning', 'Personal', 'Work'],
    labels: [['Review', 'blue'], ['Planning', 'purple']],
    subtasks: [
      ['Empty inboxes and capture loose notes into tasks', 10],
      ['Review calendar: last week and the next two weeks', 10],
      ['Update every active project with a next action', 10],
      ['Pick top 3 priorities and block focus time for them', 10],
      ['Archive done tasks and clean up the board', 5],
    ],
    checklists: [
      { title: 'Weekly Reset', items: ['Overdue tasks rescheduled or dropped', 'Goals progress updated', 'Habits streaks reviewed'] },
    ],
  }),
  seed({
    id: 'default-task-daily-plan', kind: 'task', category: 'Personal', icon: 'sun',
    name: 'Daily Plan', title: 'Plan for [Date]',
    body: [
      'Purpose: decide in a few minutes what makes today a success, protect time for it, and end the day with a short note for tomorrow.', '',
      'Most important task (MIT):', '', 'Two supporting tasks:', '1. ', '2. ', '',
      'Time blocks:', '- Morning focus:', '- Afternoon:', '- Admin / email:', '',
      'End-of-day note:', 'What got done, what moves to tomorrow.',
    ],
    priority: 'medium', duration: 15, tags: ['Planning', 'Personal', 'Work'],
    labels: [['Planning', 'purple'], ['Daily', 'yellow']],
    subtasks: [
      ['Choose the one most important task', 3],
      ['Block a 90-minute focus session for it', 3],
      ['Batch small tasks into one admin block', 4],
      ['Write a 2-line end-of-day note', 5],
    ],
    checklists: [{ title: 'Shutdown Ritual', items: ['Inbox zero or triaged', 'Tomorrow MIT chosen', 'Desk and tabs cleared'] }],
  }),
  seed({
    id: 'default-task-home-deep-clean', kind: 'task', category: 'Personal', icon: 'home',
    name: 'Home Deep Clean', title: 'Deep Clean: [Room / Whole Home]',
    body: [
      'Purpose: a focused room-by-room deep clean with a clear finish line, so the home feels reset without spending the entire weekend on it.', '','Focus areas:', '- Kitchen', '- Bathroom', '- Bedroom', '- Living room', '', 'Supplies needed:', '- ', '', 'Donate / throw away:', '- '],
    priority: 'low', duration: 180, tags: ['Home', 'Personal'],
    labels: [['Chores', 'yellow'], ['Home', 'teal']],
    subtasks: [
      ['Declutter surfaces and collect donate items', 30],
      ['Kitchen: fridge, oven, cabinets fronts', 45],
      ['Bathroom: scrub, descale, replace towels', 30],
      ['Bedroom: wash bedding, vacuum under bed', 30],
      ['Floors everywhere, then take out trash and recycling', 30],
    ],
    checklists: [{ title: 'Finish Line', items: ['Donation bag dropped off', 'Supplies restocked list written', 'Next deep clean scheduled'] }],
  }),
  seed({
    id: 'default-task-trip-planning', kind: 'task', category: 'Personal', icon: 'plane',
    name: 'Trip Planning', title: 'Trip: [Destination] — [Dates]',
    body: [
      'Purpose: plan a trip end to end, from budget and bookings to packing and paperwork, so travel days are relaxed instead of rushed.', '',
      'Trip basics:', '- Travelers:', '- Budget:', '- Dates:', '',
      'Bookings:', '- Transport:', '- Stay:', '- Activities:', '',
      'Itinerary draft:', '- Day 1:', '- Day 2:', '',
      'Emergency info:', 'Insurance, embassy, local emergency number.',
    ],
    priority: 'medium', duration: 120, tags: ['Travel', 'Personal', 'Planning', 'Finance'],
    labels: [['Planning', 'purple'], ['Travel', 'blue']],
    subtasks: [
      ['Set budget and compare flight / train options', 30],
      ['Book accommodation close to main plans', 25],
      ['Check passport, visa and travel insurance', 15],
      ['Draft a loose day-by-day itinerary', 30],
      ['Pack using the checklist below 2 days before', 20],
    ],
    checklists: [
      { title: 'Packing', items: ['Passport / ID and tickets', 'Chargers and adapters', 'Medications', 'Weather-appropriate clothes', 'Copies of bookings offline'] },
      { title: 'Before Leaving Home', items: ['Plants and pets arranged', 'Bank notified of travel', 'Out-of-office set'] },
    ],
  }),
  seed({
    id: 'default-task-event-planning', kind: 'task', category: 'Personal', icon: 'star',
    name: 'Event Planning', title: 'Event: [Name] on [Date]',
    body: [
      'Purpose: organize a party, meetup or celebration with a budget, guest list and run of show, so the day itself feels effortless for the host.', '','Event goal & vibe:', '', 'Guest count:', '', 'Budget:', '', 'Venue options:', '- ', '', 'Run of show:', '- [Time] Item'],
    priority: 'medium', duration: 120, tags: ['Planning', 'Personal', 'Team'],
    labels: [['Planning', 'purple'], ['Event', 'pink']],
    subtasks: [
      ['Set date, budget and guest list', 20],
      ['Book venue or confirm location', 20],
      ['Send invitations and track RSVPs', 20],
      ['Order food, drinks and decorations', 30],
      ['Write the run of show and assign helpers', 20],
    ],
    checklists: [{ title: 'Day Before', items: ['Final headcount confirmed', 'Supplies packed', 'Reminders sent to guests'] }],
  }),
  // ---- Finance ---------------------------------------------------------------
  seed({
    id: 'default-task-tax-prep', kind: 'task', category: 'Finance', icon: 'wallet',
    name: 'Tax Return Preparation', title: 'Taxes [Year]',
    body: [
      'Purpose: file on time with every document in one place, fewer surprises and a clean archive you can reuse next year.', '','Filing deadline:', '', 'Documents to gather:', '- Income statements', '- Deduction receipts', '- Previous year return', '', 'Questions for accountant:', '- '],
    priority: 'high', duration: 120, tags: ['Finance', 'Personal', 'Planning'],
    labels: [['Taxes', 'orange'], ['Finance', 'green']],
    subtasks: [
      ['Collect income documents from every source', 30],
      ['Gather receipts for deductible expenses', 30],
      ['Review last year return for carry-overs', 15],
      ['File or send everything to the accountant', 30],
      ['Save confirmation and set a payment reminder', 10],
    ],
    checklists: [{ title: 'Filed', items: ['Confirmation number saved', 'Payment or refund date noted', 'Documents archived in one folder'] }],
  }),
  // ---- Habits ----------------------------------------------------------------
  seed({
    id: 'default-task-habit-morning-routine', kind: 'task', category: 'Habits', icon: 'repeat',
    name: 'Morning Routine', title: 'Morning Routine',
    body: [
      'Why this routine:', 'Start the day calm and intentional before reacting to messages.', '',
      'Cue: alarm goes off at [time].', 'Reward: coffee / tea after the last step.', '',
      'Tip: make it a recurring daily task so your streak shows on Habits & Insights.',
    ],
    priority: 'medium', duration: 45, tags: ['Habits', 'Health', 'Personal'],
    labels: [['Habit', 'green'], ['Morning', 'yellow']],
    subtasks: [
      ['Drink a glass of water', 2],
      ['Stretch or move for 10 minutes', 10],
      ['Make the bed and open the curtains', 3],
      ['Review today plan and pick the MIT', 10],
      ['Read or journal for 15 minutes', 15],
    ],
    checklists: [{ title: 'Keep the Streak', items: ['Routine adjusted after one week if it feels too long', 'Phone stays on airplane mode until done', 'Routine finished before 9:00'] }],
  }),
  seed({
    id: 'default-task-habit-reading', kind: 'task', category: 'Habits', icon: 'book',
    name: 'Daily Reading Habit', title: 'Read 20 Pages',
    body: [
      'Purpose: build a sustainable daily reading habit with a small, specific target, a fixed trigger in your evening and a one-line reflection to remember more.', '','Current book:', '', 'Habit stack: after dinner, before screens.', '', 'Track: pages read today / total.'],
    priority: 'low', duration: 30, tags: ['Habits', 'Personal', 'Study'],
    labels: [['Habit', 'green'], ['Reading', 'yellow']],
    subtasks: [['Pick a cozy spot and put the phone away', 2], ['Note the page number in the task log', 2], ['Read 20 pages', 25], ['Write one sentence about what stood out', 5]],
    checklists: [{ title: 'Environment', items: ['Next book chosen before finishing this one', 'Book left on the pillow / desk', 'Phone in another room'] }],
  }),
  seed({
    id: 'default-task-habit-workout', kind: 'task', category: 'Habits', icon: 'dumbbell',
    name: 'Workout Session', title: 'Workout — [Focus: Strength / Cardio / Mobility]',
    body: [
      'Purpose: a repeatable workout session with a simple warm-up, main set and cool-down, plus a short log so you can see progress week over week.', '','Plan:', '- Warm-up:', '- Main set:', '- Cool-down:', '', 'Log:', '- Weights / distance:', '- How it felt (1-5):'],
    priority: 'medium', duration: 60, tags: ['Habits', 'Health', 'Personal'],
    labels: [['Fitness', 'red'], ['Habit', 'green']],
    subtasks: [['Warm up for 10 minutes', 10], ['Main workout block', 35], ['Cool down and stretch', 10], ['Log results', 5]],
    checklists: [{ title: 'Recovery', items: ['Water bottle refilled', 'Protein / meal within 2 hours', '7+ hours sleep planned'] }],
  }),
  seed({
    id: 'default-note-habit-tracker', kind: 'note', category: 'Habits', icon: 'flame',
    name: 'Habit Tracker Plan', title: 'Habit Plan: [Habit]',
    body: [
      'Habit (specific and small):', 'e.g. 10 push-ups after brushing teeth.', '',
      'Identity:', 'I am the kind of person who...', '',
      'Cue → Routine → Reward:', '- Cue:', '- Routine:', '- Reward:', '',
      'Obstacles & if-then plans:', '- If [obstacle], then I will [backup].', '',
      'Weekly check-in:', '- Days done: _/7', '- What helped:', '- What to adjust:',
    ],
    priority: 'low', duration: 20, tags: ['Habits', 'Health', 'Personal'],
    labels: [['Health', 'teal'], ['Habit', 'green']],
    checklists: [{ title: 'Set Up for Success', items: ['Habit added on the Habits page', 'Reminder time set', 'Accountability partner told'] }],
  }),
  // ---- Goals -----------------------------------------------------------------
  seed({
    id: 'default-note-quarterly-okrs', kind: 'note', category: 'Goals', icon: 'target',
    name: 'Quarterly OKRs', title: 'OKRs — Q[1-4] [Year]',
    body: [
      'Objective 1:', 'Qualitative, inspiring outcome.', '- KR 1.1 (measurable):', '- KR 1.2:', '- KR 1.3:', '',
      'Objective 2:', '- KR 2.1:', '- KR 2.2:', '',
      'Not doing this quarter:', '- ', '',
      'Monthly check-in scores (0.0-1.0):', '- Month 1:', '- Month 2:', '- Month 3:',
    ],
    priority: 'high', duration: 60, tags: ['Goals', 'Planning', 'Work'],
    labels: [['OKR', 'purple'], ['Goal', 'blue']],
    checklists: [
      { title: 'Quality Check', items: ['2-3 objectives maximum', 'Every KR is a number, not a task', 'Each KR has an owner', 'Goals created on the Goals page'] },
    ],
  }),
  seed({
    id: 'default-task-goal-milestones', kind: 'task', category: 'Goals', icon: 'trophy',
    name: 'Goal Milestone Plan', title: 'Goal: [Outcome] by [Date]',
    body: [
      'Purpose: turn a big goal into dated milestones, one clear next action and a weekly review habit, so progress is visible instead of vague.', '',
      'SMART goal:', '- Specific:', '- Measurable:', '- Achievable:', '- Relevant:', '- Time-bound:', '',
      'Why it matters to me:', '', 'Lead indicators to track weekly:', '- ',
    ],
    priority: 'high', duration: 45, tags: ['Goals', 'Planning', 'Personal'],
    labels: [['Goal', 'blue'], ['Milestone', 'purple']],
    subtasks: [
      ['Write the goal in SMART form', 10],
      ['Break it into 3-5 milestones with dates', 15],
      ['Define the first next action for milestone 1', 5],
      ['Schedule a weekly 10-minute progress review', 5],
      ['Share the goal with an accountability partner', 10],
    ],
    checklists: [{ title: 'Milestones', items: ['Milestone 1 — 25%', 'Milestone 2 — 50%', 'Milestone 3 — 75%', 'Goal achieved — celebrate'] }],
  }),
  seed({
    id: 'default-task-goal-30-day-challenge', kind: 'task', category: 'Goals', icon: 'flame',
    name: '30-Day Challenge', title: '30-Day Challenge: [Challenge]',
    body: [
      'Purpose: commit to one small daily action for 30 days, with simple rules, weekly checkpoints and a reward that makes finishing feel worth it.', '','Challenge rules:', '', 'Start date:', '', 'Reward at day 30:', '', 'Daily log:', '- Day 1:'],
    priority: 'medium', duration: 20, tags: ['Goals', 'Habits', 'Personal'],
    labels: [['Goal', 'blue'], ['Challenge', 'orange']],
    subtasks: [['Define clear daily rules', 5], ['Pick start date and reward', 5], ['Set a daily reminder', 5], ['Review at day 7, 14 and 21', 5]],
    checklists: [{ title: 'Checkpoints', items: ['Week 1 complete', 'Week 2 complete', 'Week 3 complete', 'Day 30 — reward claimed'] }],
  }),
  // ---- Personal notes ----------------------------------------------------------
  seed({
    id: 'default-note-daily-journal', kind: 'note', category: 'Personal', icon: 'pen',
    name: 'Daily Journal', title: 'Journal — [Date]',
    body: [
      'Purpose: a five-to-ten minute end-of-day reflection to track mood and energy, notice what went well and set a gentle intention for tomorrow.', '',
      'Mood (1-5):', 'Energy (1-5):', '',
      'Three things I am grateful for:', '1. ', '2. ', '3. ', '',
      'What happened today:', '', 'One thing I learned:', '', 'Tomorrow I want to:', '',
    ],
    priority: 'low', duration: 10, tags: ['Personal', 'Health', 'Habits'],
    labels: [['Wellbeing', 'teal'], ['Journal', 'pink']],
    checklists: [{ title: 'Reflection', items: ['Phone away while writing', 'Wrote without editing for 5 minutes', 'Noted one win, however small'] }],
  }),
  seed({
    id: 'default-note-meal-plan', kind: 'note', category: 'Personal', icon: 'utensils',
    name: 'Weekly Meal Plan', title: 'Meals — Week of [Date]',
    body: [
      'Purpose: plan the week of meals once, shop once and prep ahead, which saves money, reduces food waste and removes daily what-to-eat stress.', '',
      'Monday:', 'Tuesday:', 'Wednesday:', 'Thursday:', 'Friday:', 'Weekend:', '',
      'Prep day tasks:', '- ', '',
      'Grocery list:', '- Produce:', '- Protein:', '- Pantry:', '- Other:',
    ],
    priority: 'low', duration: 30, tags: ['Home', 'Health', 'Finance'],
    labels: [['Home', 'teal'], ['Meal Plan', 'green']],
    checklists: [{ title: 'Before Shopping', items: ['Checked fridge and pantry', 'Budget set', 'Leftovers planned for lunches'] }],
  }),
  seed({
    id: 'default-note-monthly-budget-plan', kind: 'note', category: 'Finance', icon: 'wallet',
    name: 'Monthly Budget Plan', title: 'Budget — [Month Year]',
    body: [
      'Income:', '- Salary:', '- Other:', '',
      'Fixed costs:', '- Rent / mortgage:', '- Utilities:', '- Subscriptions:', '',
      'Variable spending targets:', '- Groceries:', '- Transport:', '- Fun:', '',
      'Savings & debt:', '- Savings transfer:', '- Extra debt payment:', '',
      'End-of-month review:', 'Where did I overspend? What will I change?',
    ],
    priority: 'medium', duration: 40, tags: ['Finance', 'Planning', 'Personal'],
    labels: [['Finance', 'teal'], ['Budget', 'green']],
    checklists: [{ title: 'Money Hygiene', items: ['Savings transfer automated', 'Unused subscriptions cancelled', 'Bills due dates added as tasks'] }],
  }),
];


// ---- Study / Family / School (gallery groups) ----------------------------
const GROUP_TEMPLATES: DefaultGalleryTemplate[] = [
  seed({
    id: 'default-task-study-plan-week', kind: 'task', category: 'Study', icon: 'book',
    name: 'Weekly Study Plan', title: 'Study plan: week of [date]',
    summary: 'Plan a week of study sessions across all your subjects.',
    body: [
      'Subjects this week:', '- ', '',
      'Goal for the week:', 'What should I be able to do by Sunday?', '',
      'Sessions:', '- Mon:', '- Wed:', '- Fri:', '',
      'Review on Sunday:', 'What stuck? What needs another pass?',
    ],
    priority: 'medium', duration: 45, tags: ['Study', 'Planning', 'School'],
    labels: [['Study', 'yellow'], ['Weekly', 'blue']],
    subtasks: [
      ['List every subject and what is due this week', 10],
      ['Pick 3 focus topics and write one goal each', 10],
      ['Block study sessions in the calendar (25–50 min each)', 10],
      ['Prepare materials: notes, past papers, flashcards', 10],
      ['Sunday: review the week and plan the next one', 15],
    ],
    checklists: [{ title: 'Before each session', items: ['Phone on Do Not Disturb', 'One clear goal written down', 'Water and materials ready'] }],
    columns: ['To learn', 'Practicing', 'Review', 'Mastered'],
    exampleTasks: ['Biology: cell structure flashcards', 'Math: 10 practice problems on derivatives', 'History: summarise chapter 4'],
    exampleNotes: ['Weekly goals', 'Topics I keep getting wrong'],
  }),
  seed({
    id: 'default-note-flashcards', kind: 'note', category: 'Study', icon: 'lightbulb',
    name: 'Flashcard Deck', title: 'Flashcards: [topic]',
    summary: 'Write question-and-answer cards for active recall practice.',
    body: [
      'Topic:', '', 'Cards:', 'Q: ', 'A: ', '', 'Q: ', 'A: ', '', 'Q: ', 'A: ', '',
      'Hard cards (review again tomorrow):', '- ',
    ],
    priority: 'low', duration: 20, tags: ['Study', 'School'],
    labels: [['Flashcards', 'yellow']],
    checklists: [{ title: 'Spaced review', items: ['Day 1 review', 'Day 3 review', 'Day 7 review', 'Day 14 review'] }],
    columns: ['New cards', 'Learning', 'Review', 'Known'],
    exampleTasks: ['Review hard cards', 'Add 10 new cards from lecture'],
    exampleNotes: ['Chemistry: periodic table groups', 'Spanish: irregular verbs'],
  }),
  seed({
    id: 'default-task-study-session', kind: 'task', category: 'Study', icon: 'target',
    name: 'Focused Study Session', title: 'Study session: [subject]',
    summary: 'Run one distraction-free study block with a clear goal and a short review.',
    body: [
      'Goal for this session:', '', 'Method:', 'Active recall / practice problems / teach-back', '',
      'What I learned:', '- ', '', 'Still unclear:', '- ',
    ],
    priority: 'medium', duration: 50, tags: ['Study', 'Habits'],
    labels: [['Deep Focus', 'purple']],
    subtasks: [
      ['Write the session goal in one sentence', 2],
      ['Focus block 1 (25 min)', 25],
      ['Short break (5 min)', 5],
      ['Focus block 2 (15 min)', 15],
      ['Write 3 takeaways and 1 open question', 3],
    ],
    columns: ['Planned', 'In session', 'Done'],
    exampleTasks: ['Physics: momentum problems', 'Essay outline: intro and 3 points'],
    exampleNotes: ['Session takeaways'],
  }),
  seed({
    id: 'default-task-exam-countdown', kind: 'task', category: 'Study', icon: 'calendar',
    name: 'Exam Countdown', title: 'Exam countdown: [course] on [date]',
    summary: 'Spread exam revision over the weeks before the test so nothing is left to the last night.',
    body: [
      'Exam date:', '', 'Format:', 'Multiple choice / essay / problems', '',
      'Topics (rate red / amber / green):', '- ', '', 'Plan:', '- 3 weeks out:', '- 2 weeks out:', '- Last week:',
    ],
    priority: 'high', duration: 60, tags: ['Study', 'School', 'Planning'],
    labels: [['Exam', 'red'], ['Countdown', 'orange']],
    subtasks: [
      ['List every topic on the syllabus and rate confidence', 20],
      ['Schedule red topics first, two sessions each', 10],
      ['Do one full past paper under timed conditions', 90],
      ['Mark the paper and re-study the weakest topic', 45],
      ['Last day: light review and early night', 30],
    ],
    checklists: [{ title: 'Exam day', items: ['ID and pens packed', 'Route and start time checked', 'Calculator charged / batteries'] }],
    columns: ['Red topics', 'Amber topics', 'Green topics', 'Exam ready'],
    exampleTasks: ['Past paper 2023', 'Re-read lecture 6 notes', 'Ask teacher about question 4'],
    exampleNotes: ['Formula sheet', 'Mistakes log'],
  }),
  seed({
    id: 'default-task-homework-tracker', kind: 'task', category: 'School', icon: 'clipboard',
    name: 'Homework Tracker', title: 'Homework: [class] due [date]',
    summary: 'Track each homework assignment from given to handed in.',
    body: [
      'Class:', '', 'What to do:', '', 'Due:', '', 'Questions for the teacher:', '- ',
    ],
    priority: 'medium', duration: 30, tags: ['School', 'Study'],
    labels: [['Homework', 'blue']],
    subtasks: [
      ['Read the instructions and note the due date', 5],
      ['Gather books, worksheets and links', 5],
      ['Do the work', 30],
      ['Check answers and neatness', 5],
      ['Hand in / upload and mark as done', 2],
    ],
    columns: ['Assigned', 'Doing', 'Ready to hand in', 'Handed in'],
    exampleTasks: ['Math worksheet p. 42', 'English: read chapter 3', 'Science: lab write-up'],
    exampleNotes: ['Teacher feedback'],
  }),
  seed({
    id: 'default-task-school-project', kind: 'task', category: 'School', icon: 'graduation',
    name: 'School Group Project', title: 'Group project: [topic]',
    summary: 'Split a group project into parts with owners and check-in dates.',
    body: [
      'Topic:', '', 'Team members and roles:', '- ', '', 'Final deliverable:', 'Poster / slides / report', '',
      'Check-in dates:', '- ', '', 'Due date:',
    ],
    priority: 'high', duration: 90, tags: ['School', 'Team', 'Project'],
    labels: [['Group work', 'purple'], ['School', 'blue']],
    subtasks: [
      ['Agree on the topic and the final format', 15],
      ['Split the work and give every part an owner', 15],
      ['Research and gather sources', 60],
      ['Merge everyone\'s parts into one draft', 30],
      ['Rehearse the presentation together', 30],
    ],
    checklists: [{ title: 'Before handing in', items: ['Every member\'s name included', 'Sources listed', 'Spelling checked', 'File uploaded on time'] }],
    columns: ['To do', 'Researching', 'Drafting', 'Final check', 'Submitted'],
    exampleTasks: ['Find 5 sources', 'Design title slide', 'Write conclusion'],
    exampleNotes: ['Meeting notes', 'Source list'],
  }),
  seed({
    id: 'default-task-family-week', kind: 'task', category: 'Family', icon: 'home',
    name: 'Family Week Planner', title: 'Family week: [dates]',
    summary: 'Plan the family week: school runs, activities, meals and who does what.',
    body: [
      'This week:', '- Appointments:', '- Activities and practices:', '- Visitors / events:', '',
      'Who drives where:', '- ', '', 'Meals:', 'See meal plan', '',
      'Family time:', 'One thing we do together this week:',
    ],
    priority: 'medium', duration: 30, tags: ['Family', 'Home', 'Planning'],
    labels: [['Family', 'pink'], ['Weekly', 'blue']],
    subtasks: [
      ['Collect everyone\'s appointments and activities', 10],
      ['Assign drivers for each pick-up and drop-off', 5],
      ['Plan dinners and write the shopping list', 10],
      ['Pick one family activity for the weekend', 5],
    ],
    checklists: [{ title: 'Sunday reset', items: ['School bags packed', 'Calendar shared with everyone', 'Lunch money / snacks ready'] }],
    columns: ['To plan', 'This week', 'Today', 'Done'],
    exampleTasks: ['Dentist: Maya, Tue 4pm', 'Soccer practice drop-off', 'Buy birthday present for Grandma'],
    exampleNotes: ['Family calendar', 'Weekend ideas'],
  }),
  seed({
    id: 'default-task-family-chores', kind: 'task', category: 'Family', icon: 'repeat',
    name: 'Family Chore Chart', title: 'Chores: week of [date]',
    summary: 'Share household chores fairly and track who finished what.',
    body: [
      'Chores and owners:', '- Dishes:', '- Laundry:', '- Trash and recycling:', '- Tidy rooms:', '- Pets:', '',
      'Reward for a full week:', '',
    ],
    priority: 'low', duration: 15, tags: ['Family', 'Home', 'Habits'],
    labels: [['Chores', 'green']],
    subtasks: [
      ['List all weekly chores', 5],
      ['Assign chores by age and rotate from last week', 5],
      ['Mid-week check: what is still open?', 5],
      ['Sunday: celebrate and hand out the reward', 5],
    ],
    columns: ['To do', 'Doing', 'Done'],
    exampleTasks: ['Empty dishwasher (Leo)', 'Feed the cat (Maya)', 'Take out recycling (Dad)'],
    exampleNotes: ['Chore rotation'],
  }),
  seed({
    id: 'default-note-meal-plan', kind: 'note', category: 'Family', icon: 'utensils',
    name: 'Family Meal Plan', title: 'Meals: week of [date]',
    summary: 'Plan dinners for the week and build one shopping list from them.',
    body: [
      'Mon:', 'Tue:', 'Wed:', 'Thu:', 'Fri:', 'Sat:', 'Sun:', '',
      'Shopping list:', '- Produce:', '- Dairy:', '- Pantry:', '- Other:', '',
      'Leftovers plan:', '',
    ],
    priority: 'low', duration: 20, tags: ['Family', 'Home', 'Health'],
    labels: [['Meals', 'orange']],
    checklists: [{ title: 'Before shopping', items: ['Checked fridge and pantry', 'Allergies and preferences covered', 'Budget set'] }],
    columns: ['Ideas', 'This week', 'Shopping', 'Cooked'],
    exampleTasks: ['Order groceries', 'Prep Sunday batch cooking'],
    exampleNotes: ['Favourite recipes', 'Shopping list'],
  }),
  seed({
    id: 'default-task-family-trip', kind: 'task', category: 'Family', icon: 'plane',
    name: 'Family Trip', title: 'Trip: [destination], [dates]',
    summary: 'Plan a family trip from booking to packing, with a list for every person.',
    body: [
      'Destination:', '', 'Dates:', '', 'Budget:', '', 'Bookings:', '- Travel:', '- Stay:', '- Activities:', '',
      'Packing per person:', '- ',
    ],
    priority: 'medium', duration: 60, tags: ['Family', 'Travel', 'Planning'],
    labels: [['Trip', 'teal'], ['Family', 'pink']],
    subtasks: [
      ['Agree on dates and budget', 15],
      ['Book travel and accommodation', 30],
      ['Pick 2–3 activities everyone will enjoy', 15],
      ['Write packing lists for each person', 15],
      ['Arrange pet / plant care and house check', 10],
    ],
    checklists: [{ title: 'Leaving day', items: ['Passports / IDs', 'Chargers', 'Snacks for the road', 'Doors locked, heating off'] }],
    columns: ['Ideas', 'To book', 'Booked', 'Packed'],
    exampleTasks: ['Book hotel', 'Renew Leo\'s passport', 'Buy travel snacks'],
    exampleNotes: ['Itinerary', 'Packing list'],
  }),
  seed({
    id: 'default-note-family-meeting', kind: 'note', category: 'Family', icon: 'users',
    name: 'Family Meeting', title: 'Family meeting: [date]',
    summary: 'Run a short weekly family check-in: wins, problems and plans.',
    body: [
      'Wins this week:', '- ', '', 'Something that bothered us:', '- ', '',
      'Plans for next week:', '- ', '', 'Decisions:', '- ',
    ],
    priority: 'low', duration: 20, tags: ['Family', 'Home', 'Meetings'],
    labels: [['Family', 'pink']],
    checklists: [{ title: 'After the meeting', items: ['Decisions added as tasks', 'Calendar updated', 'Next meeting date set'] }],
    columns: ['Topics', 'Decided', 'Doing', 'Done'],
    exampleTasks: ['Plan Saturday picnic', 'New bedtime routine'],
    exampleNotes: ['Meeting notes'],
  }),
];

// Group, default columns and summary for every built-in template so the gallery reads consistently.
const CATEGORY_GROUP: Record<DefaultTemplateCategory, TemplateGroup> = {
  Projects: 'Work', Work: 'Work', Meetings: 'Work', Engineering: 'Work',
  School: 'School', Study: 'Study', Family: 'Family',
  Personal: 'Personal', Habits: 'Personal', Goals: 'Personal', Finance: 'Personal', Creative: 'Personal',
};
const GROUP_DEFAULT_COLUMNS: Record<TemplateGroup, string[]> = {
  School: ['To do', 'In progress', 'Submitted', 'Graded'],
  Study: ['To learn', 'Practicing', 'Review', 'Mastered'],
  Work: ['Backlog', 'This week', 'In progress', 'Review', 'Done'],
  Personal: ['Ideas', 'Planned', 'Doing', 'Done'],
  Family: ['To plan', 'This week', 'In progress', 'Done'],
};
function deriveSummary(description: string): string {
  const line = description.split('\n').map(l => l.trim()).find(l => l && !l.endsWith(':') && !l.startsWith('-') && !/^\d+\./.test(l)) || '';
  return line.length > 120 ? line.slice(0, 117).trimEnd() + '…' : line;
}
function enrichTemplate(t: DefaultGalleryTemplate): DefaultGalleryTemplate {
  const group = t.group || CATEGORY_GROUP[t.category || 'Work'] || 'Work';
  return {
    ...t,
    group,
    summary: t.summary || deriveSummary(t.description),
    columns: t.columns || GROUP_DEFAULT_COLUMNS[group],
    exampleTasks: t.exampleTasks || (t.kind === 'task' ? t.subtasks.slice(0, 3).map(s => s.text) : []),
    exampleNotes: t.exampleNotes || (t.kind === 'note' ? [t.name] : []),
  };
}

const CORE_TEMPLATE_META: Record<string, { category: DefaultTemplateCategory; icon: DefaultTemplateIcon }> = {
  'default-task-weekly-sprint': { category: 'Projects', icon: 'calendar' },
  'default-task-bug-triage': { category: 'Engineering', icon: 'bug' },
  'default-task-assignment': { category: 'School', icon: 'pen' },
  'default-task-exam-prep': { category: 'School', icon: 'graduation' },
  'default-task-budget-checkin': { category: 'Finance', icon: 'wallet' },
  'default-task-workout': { category: 'Habits', icon: 'heart' },
  'default-note-meeting': { category: 'Meetings', icon: 'users' },
  'default-note-cornell': { category: 'School', icon: 'book' },
  'default-note-project-brief': { category: 'Projects', icon: 'file' },
  'default-note-creative-brainstorm': { category: 'Creative', icon: 'lightbulb' },
};

export const DEFAULT_GALLERY_TEMPLATES: DefaultGalleryTemplate[] = [
  ...CORE_TEMPLATES.map(t => ({ ...t, ...(CORE_TEMPLATE_META[t.id] || { category: 'Work' as const, icon: 'file' as const }) })),
  ...EXTRA_TEMPLATES,
  ...GROUP_TEMPLATES,
].map(enrichTemplate);

