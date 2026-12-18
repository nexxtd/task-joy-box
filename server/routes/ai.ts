import { Router, Response, Request } from 'express';
import OpenAI from 'openai';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import { db } from '../db.js';
import { users, userSettings, tasks, boards, columns, aiRequests, notes, goals, habits, projects, projectMembers } from '../../shared/schema.js';
import { and, eq, desc } from 'drizzle-orm';
import { assistantInstructions, parseAssistantReply } from '../lib/scopedAssistant.js';
import { getCalendarEventsForAI } from './calendar.js';
import { getSetting } from '../lib/settings.js';
import { tierRank } from '../lib/tier.js';
import { resolveEffectiveUserPlan } from '../lib/orgLifecycle.js';
import { normalizeLanguageCode } from '../lib/language.js';
import { languageDisplayLabel, translateAnalytics } from '../../shared/analyticsI18n.js';

const router = Router();

// Cache for storing similar requests to reduce API usage
const requestCache = new Map<string, { response: any; timestamp: number }>();
const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes cache duration

let openRouter: OpenAI | null = null;

if (!process.env.OPENROUTER_API_KEY) {
  console.warn('WARNING: OPENROUTER_API_KEY is not set. AI features will be unavailable.');
} else {
  try {
    openRouter = new OpenAI({
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: process.env.OPENROUTER_API_KEY,
    });
    console.log('OpenRouter service initialized successfully');
  } catch (e) {
    console.error('ERROR: Failed to initialize OpenRouter service:', e);
  }
}

function getOpenRouter(): OpenAI | null {
  if (openRouter) return openRouter;
  if (!process.env.OPENROUTER_API_KEY) {
    return null;
  }
  try {
    openRouter = new OpenAI({
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: process.env.OPENROUTER_API_KEY,
    });
    return openRouter;
  } catch (e) {
    console.error('Failed to initialize OpenRouter:', e);
    return null;
  }
}

const AI_MODEL = process.env.AI_MODEL || 'openrouter/free';

// Free-tier rotation: `openrouter/free` auto-routes to whichever free model has
// capacity, but each free model has its own rate limit. When one is exhausted
// or flaky, cycle through the other live free models so a single model's quota
// can't take down the whole AI service.
const FREE_MODEL_ROTATION = [
  'openrouter/free',
  'liquid/lfm-2.5-2.6b:free',
  'nvidia/nemotron-3.5-lightning:free',
  'dots-studio/dots-3-note-preview:free',
  'recursive/flint-v1.0:free',
  'baidu/ernie-5.5-flash-preview:free',
  'thinkingmachines/inkling-2-small:free',
  'google/gemma-4-31b-it:free',
];

function modelForAttempt(attempt: number): string {
  const pool = AI_MODEL === 'openrouter/free'
    ? FREE_MODEL_ROTATION
    : [AI_MODEL, ...FREE_MODEL_ROTATION.filter(m => m !== AI_MODEL)];
  return pool[attempt % pool.length];
}

// Helper function to create cache key based on request parameters
function createCacheKey(input: string, model: string): string {
  // Create a hash-like key from the input and model
  const inputHash = Array.from(input).reduce((acc, char) =>
    acc + char.charCodeAt(0), 0);
  return `${model}:${inputHash}:${Math.floor(input.length / 100)}`;
}

// Free AI models frequently truncate their JSON or leave trailing junk —
// repair the most common damage: drop trailing commas and close unclosed braces.
function repairJson(text: string): unknown {
  const start = text.indexOf('{');
  if (start === -1) return undefined;
  let candidate = text.slice(start).replace(/,\s*([}\]])/g, '$1');
  for (let i = 0; i < 12; i++) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length > 0) {
        return parsed;
      }
    } catch (parseError) {
      // keep closing braces
    }
    candidate += '}';
  }
  return undefined;
}

async function extractJsonFromResponse(text: string) {
  // Try to find JSON within code blocks first
  const codeBlockMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  let jsonText = codeBlockMatch ? codeBlockMatch[1].trim() : text;

  // Find the actual JSON portion if it's mixed with other text
  const jsonStart = jsonText.indexOf('{');
  const jsonEnd = jsonText.lastIndexOf('}') + 1;

  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    jsonText = jsonText.substring(jsonStart, jsonEnd);
  }

  // Try the full slice first, then progressively drop trailing junk after each '}'.
  const candidates = [jsonText];
  for (let i = jsonText.lastIndexOf('}'); i > 0; i = jsonText.lastIndexOf('}', i - 1)) {
    candidates.push(jsonText.slice(0, i + 1));
  }
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch (parseError) {
      // keep trying shorter slices
    }
  }

  // Repair pass: close unclosed braces and drop trailing commas.
  const repaired = repairJson(jsonText);
  if (repaired !== undefined) return repaired;

  console.error('Failed to parse AI response:', text);
  throw new Error('Invalid JSON response from AI service');
}

function sanitize(str: string): string {
  return str.trim().replace(/<[^>]*>/g, '').slice(0, 2000);
}

function parsePositiveInt(value: unknown): number | null {
  const parsed = Number.parseInt(String(value), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

async function getAuthenticatedUser(req: AuthRequest, res: Response) {
  if (!req.userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return null;
  }

  const [user] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      subscriptionTier: users.subscriptionTier,
      subscriptionStatus: users.subscriptionStatus,
    })
    .from(users)
    .where(eq(users.id, req.userId))
    .limit(1);

  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return null;
  }

  const effectivePlan = await resolveEffectiveUserPlan(user.id);
  return {
    ...user,
    subscriptionTier: effectivePlan.tier,
    subscriptionStatus: effectivePlan.status,
  };
}

async function requireProTier(req: AuthRequest, res: Response) {
  const user = await getAuthenticatedUser(req, res);
  if (!user) return null;

  const requiredTier = (await getSetting('feature_ai_tier', 'pro')) || 'pro';
  const userTier = user.subscriptionTier?.toLowerCase() || 'free';
  const active = ['active', 'trialing'].includes(user.subscriptionStatus || '');
  if (tierRank(userTier) < tierRank(requiredTier) || !active) {
    res.status(403).json({
      error: 'Pro subscription required',
      currentTier: userTier,
      currentStatus: user.subscriptionStatus || 'inactive',
      requiredTier,
    });
    return null;
  }

  const effectivePlan = await resolveEffectiveUserPlan(user.id);
  return {
    ...user,
    subscriptionTier: effectivePlan.tier,
    subscriptionStatus: effectivePlan.status,
  };
}

async function requirePremiumTier(req: AuthRequest, res: Response) {
  const user = await getAuthenticatedUser(req, res);
  if (!user) return null;

  const requiredTier = (await getSetting('feature_ai_tier', 'premium')) || 'premium';
  const userTier = user.subscriptionTier?.toLowerCase() || 'free';
  const active = ['active', 'trialing'].includes(user.subscriptionStatus || '');
  if (tierRank(userTier) < tierRank(requiredTier) || !active) {
    res.status(403).json({
      error: 'Premium subscription required',
      currentTier: userTier,
      currentStatus: user.subscriptionStatus || 'inactive',
      requiredTier,
    });
    return null;
  }

  const effectivePlan = await resolveEffectiveUserPlan(user.id);
  return {
    ...user,
    subscriptionTier: effectivePlan.tier,
    subscriptionStatus: effectivePlan.status,
  };
}

// Add delay function
function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Add AI request function with retry and caching
async function generateContentWithRetry(prompt: string, retries = 2, useFallback = true, forceFresh = false) {
  // Create cache key for this request
  const cacheKey = createCacheKey(prompt, AI_MODEL);
  const cached = requestCache.get(cacheKey);

  // Return cached response if available and not expired
  if (!forceFresh && cached && Date.now() - cached.timestamp < CACHE_DURATION) {
    console.log('Returning cached response');
    return cached.response;
  }

  const client = getOpenRouter();
  if (!client) {
    throw new Error('OpenRouter service is not available');
  }

  for (let i = 0; i <= retries; i++) {
    const model = modelForAttempt(i);
    try {
      const completion = await client.chat.completions.create({
        messages: [{ role: 'user', content: prompt }],
        model,
        temperature: 0.7,
        max_tokens: 4000,
      }, { timeout: 10000 });

      console.log('OpenRouter response:', JSON.stringify({ choices: completion.choices?.length, model: completion.model, id: completion.id }));

      const responseText = completion.choices?.[0]?.message?.content || '';

      // Cache the response
      requestCache.set(cacheKey, {
        response: responseText,
        timestamp: Date.now()
      });

      return responseText;
    } catch (error: any) {
      // Rate limit / transient upstream errors / timeout / model unavailable: back off, then move to next model
      const isRetryable = error.status === 429 || (error.status >= 500 && error.status <= 599) ||
        error.status === 404 || error.status === 400 || error.name === 'APIConnectionTimeoutError' || error.name === 'AbortError';

      if (isRetryable && i < retries) {
        const delayMs = 1500;
        console.log(`AI request failed (${error.status || error.name}) on ${model}; retrying with ${modelForAttempt(i + 1)} in ${delayMs}ms... (Attempt ${i + 1}/${retries + 1})`);
        await delay(delayMs);
        continue;
      }

      if (i >= retries) break;
      throw error;
    }
  }

  // All retries exhausted — fall back to the last known-good response so the
  // UI never shows an "AI unavailable" error for a previously-answered prompt.
  if (cached) {
    console.warn('AI request failed after retries; serving stale cached response.');
    return cached.response;
  }
  throw new Error('Rate limit exceeded for AI requests');
}

// Enhanced route to get user data for AI
router.post('/get-user-data', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await getAuthenticatedUser(req, res);
    if (!user) return;

    const userTasks = await db.select()
      .from(tasks)
      .leftJoin(boards, eq(tasks.boardId, boards.id))
      .leftJoin(columns, eq(tasks.columnId, columns.id))
      .where(eq(boards.userId, user.id))
      .orderBy(desc(tasks.createdAt));

    // Fetch user's boards
    const userBoards = await db.select().from(boards).where(eq(boards.userId, user.id));

    // Format the data for the AI
    const userData = {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        subscriptionTier: user.subscriptionTier,
      },
      boards: userBoards,
      tasks: userTasks.map((row: any) => ({
        id: row.tasks.id,
        title: row.tasks.title,
        description: row.tasks.description || '',
        priority: row.tasks.priority,
        dueDate: row.tasks.dueDate || null,
        createdAt: row.tasks.createdAt,
        updatedAt: row.tasks.updatedAt,
        columnId: row.tasks.columnId,
        boardId: row.tasks.boardId,
        order: row.tasks.order,
        columnName: row.columns?.title || 'Unknown',
        boardName: row.boards?.name || 'Unknown'
      })),
      taskCount: userTasks.length,
      completedCount: userTasks.filter((t: any) => t.tasks.columnId && t.columns?.title?.toLowerCase().includes('done')).length,
      pendingCount: userTasks.filter((t: any) => t.tasks.columnId && !t.columns?.title?.toLowerCase().includes('done')).length,
    };

    res.json(userData);
  } catch (error) {
    console.error('Error fetching user data:', error);
    res.status(500).json({ error: 'Failed to fetch user data' });
  }
});

// New route to create a task
router.post('/create-task', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await getAuthenticatedUser(req, res);
    if (!user) return;

    const { title, description, priority, dueDate, boardId, columnId } = req.body;
    const parsedBoardId = parsePositiveInt(boardId);
    const parsedColumnId = parsePositiveInt(columnId);

    if (!title || !parsedBoardId || !parsedColumnId) {
      return res.status(400).json({ error: 'Title, boardId, and columnId are required' });
    }

    // Verify the user owns the board
    const userBoard = await db.select().from(boards).where(
      eq(boards.id, parsedBoardId)
    ).limit(1);

    if (!userBoard.length || userBoard[0].userId !== user.id) {
      return res.status(403).json({ error: 'Access denied to this board' });
    }

    // Get the next order value for the column
    const lastTask = await db.select({ order: tasks.order })
      .from(tasks)
      .where(eq(tasks.columnId, parsedColumnId))
      .orderBy(desc(tasks.order))
      .limit(1);

    const nextOrder = lastTask.length > 0 ? lastTask[0].order + 1 : 0;

    // Insert the new task
    const [newTask] = await db.insert(tasks).values({
      title,
      description: description || '',
      priority: priority || 'none',
      dueDate: dueDate || null,
      boardId: parsedBoardId,
      columnId: parsedColumnId,
      order: nextOrder,
    }).returning();

    res.json({ task: newTask, message: 'Task created successfully' });
  } catch (error) {
    console.error('Error creating task:', error);
    res.status(500).json({ error: 'Failed to create task' });
  }
});

// New route to delete a task
router.post('/delete-task', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await getAuthenticatedUser(req, res);
    if (!user) return;

    const { taskId } = req.body;

    const parsedTaskId = parsePositiveInt(taskId);
    if (!parsedTaskId) {
      return res.status(400).json({ error: 'taskId is required' });
    }

    // Get the task and verify ownership
    const taskRows = await db.select()
      .from(tasks)
      .leftJoin(boards, eq(tasks.boardId, boards.id))
      .where(eq(tasks.id, parsedTaskId));

    if (!taskRows.length) {
      return res.status(404).json({ error: 'Task not found' });
    }

    if (taskRows[0]?.boards?.userId !== user.id) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    // Delete the task
    await db.delete(tasks).where(eq(tasks.id, parsedTaskId));

    res.json({ message: 'Task deleted successfully' });
  } catch (error) {
    console.error('Error deleting task:', error);
    res.status(500).json({ error: 'Failed to delete task' });
  }
});


// --- RESILIENT OFFLINE/FALLBACK AI ENGINES ---
// Guarantees all AI features (task builder, subtasks, scheduling, prioritization, dashboard widgets)
// continue working reliably with rich output even when upstream API quotas or rate limits occur.

function localSubtasksFallback(title: string, description: string = '') {
  const t = title.toLowerCase();
  let subtasks: string[] = [];
  if (/bug|fix|error|issue|debug|crash/i.test(t)) {
    subtasks = [
      'Reproduce the issue and isolate failing steps',
      'Trace root cause and identify affected components',
      'Implement the code fix and edge-case guardrails',
      'Run regression unit tests to verify resolution',
      'Review diff and deploy the fix',
    ];
  } else if (/feature|build|create|implement|add|develop/i.test(t)) {
    subtasks = [
      'Define functional requirements and interface spec',
      'Design component architecture and data flow',
      'Implement core logic and UI interaction',
      'Write integration tests and handle validation',
      'Finalize documentation and polish styling',
    ];
  } else if (/write|blog|post|essay|article|report|doc/i.test(t)) {
    subtasks = [
      'Gather source references and outline key arguments',
      'Draft introduction and core thesis statement',
      'Write body sections with supporting data',
      'Refine tone, verify citations, and proofread',
      'Finalize formatting and publish/export',
    ];
  } else if (/study|exam|learn|read|course/i.test(t)) {
    subtasks = [
      'Review core syllabus topics and key concepts',
      'Summarize main chapters into active recall notes',
      'Complete practice questions and problem sets',
      'Identify weak areas and re-test understanding',
      'Conduct final review of formula sheet/summary',
    ];
  } else {
    subtasks = [
      `Review scope and define requirements for "${title.slice(0, 40)}"`,
      'Break down immediate first action items and prerequisites',
      'Execute primary core work and track progress',
      'Review completed deliverables against requirements',
      'Finalize wrap-up and record next milestones',
    ];
  }
  return {
    subtasks,
    estimatedHours: Math.max(1, Math.min(8, Math.round(subtasks.length * 0.75))),
    difficulty: subtasks.length > 4 ? 'medium' : 'easy',
  };
}

function localScheduleFallback(inputTasks: any[], energyLevels: any) {
  const taskList = Array.isArray(inputTasks) && inputTasks.length > 0
    ? inputTasks
    : [{ title: 'Deep Work: Core Priority Milestone' }, { title: 'Execution & Collaboration' }, { title: 'Review & Planning' }];

  const slots = [
    { time: '09:00 AM', reason: 'High morning cognitive energy ideal for complex problem solving' },
    { time: '11:00 AM', reason: 'Sustained focus window before midday fatigue' },
    { time: '02:00 PM', reason: 'Mid-afternoon block suitable for execution and collaborative items' },
    { time: '04:00 PM', reason: 'Late afternoon lower-stress wrap up, reviews, and planning' },
  ];

  const schedule = taskList.slice(0, slots.length).map((t, idx) => ({
    time: slots[idx].time,
    task: String(t?.title || t?.name || `Task ${idx + 1}`),
    reason: slots[idx].reason,
  }));

  return {
    schedule,
    tips: [
      'Protect your first 90 minutes for priority execution before checking notifications',
      'Take a 5-minute break between time blocks to reset cognitive focus',
      'Wrap up the day with a 5-minute priority plan for tomorrow morning'
    ],
    insight: `Optimized schedule aligns ${schedule.length} priority tasks against your peak focus windows.`
  };
}

function localTaskAnalysisFallback(tasksList: any[]) {
  const list = Array.isArray(tasksList) ? tasksList : [];
  const overdue = list.filter((t: any) => t.dueDate && new Date(t.dueDate).getTime() < Date.now() && !t.completed);
  const high = list.filter((t: any) => t.priority === 'urgent' || t.priority === 'high');
  
  return {
    insights: [
      overdue.length > 0
        ? `${overdue.length} task${overdue.length > 1 ? 's are' : ' is'} overdue and should be addressed immediately.`
        : 'All tasks with due dates are currently tracking on schedule.',
      high.length > 0
        ? `${high.length} high-priority workstream${high.length > 1 ? 's are' : ' is'} active.`
        : 'No high-priority bottlenecks flagged.',
      'Task distribution supports steady sprint velocity.'
    ],
    suggestions: [
      'Group related subtasks into a focused 60-minute time block',
      'Set clear deadline tags on tasks that currently lack due dates',
      'Review completed tasks at the end of each milestone'
    ],
    priorityOrder: list.map((t: any) => String(t.id || t.title))
  };
}

function localDailyPlanFallback(tasksList: any[]) {
  const list = Array.isArray(tasksList) ? tasksList : [];
  const openTasks = list.filter((t: any) => !t.completed);
  return {
    plan: (openTasks.length > 0 ? openTasks : [{ title: 'Review Active Projects' }, { title: 'Complete Top Priority' }]).slice(0, 4).map((t: any, i: number) => ({
      slot: i === 0 ? 'Morning Peak' : i === 1 ? 'Midday Focus' : i === 2 ? 'Afternoon Sprint' : 'Wrap-up',
      task: t.title || `Priority Task ${i + 1}`,
      duration: '45 mins',
      priority: t.priority || 'medium'
    })),
    focusTheme: 'Execution & Milestone Momentum',
    peakHours: '9:00 AM - 12:00 PM'
  };
}

function localAiTaskFallback(input: string, boardColumns: any[] = [], availableTags: any[] = []) {
  const p = input.trim();
  const title = p.length > 60 ? p.slice(0, 60).replace(/\s+\S*$/, '') : p;
  const isUrgent = /urgent|critical|asap|emergency/i.test(p);
  const isHigh = /high|important|priority/i.test(p);
  const isLow = /low|minor|someday/i.test(p);
  const priority = isUrgent ? 'urgent' : isHigh ? 'high' : isLow ? 'low' : 'medium';
  
  const tags: string[] = [];
  if (Array.isArray(availableTags) && availableTags.length > 0) {
    for (const tag of availableTags) {
      if (typeof tag === 'string' && new RegExp(tag, 'i').test(p)) {
        tags.push(tag);
      }
    }
  }

  const group = Array.isArray(boardColumns) && boardColumns.length > 0 ? boardColumns[0]?.title : null;

  return {
    title: title || 'New Task',
    description: `Generated from request: "${p}". Complete all key steps and deliverables.`,
    priority,
    startDate: null,
    startTime: null,
    dueDate: null,
    dueTime: null,
    duration: 45,
    group,
    status: 'to_do',
    subtasks: [
      { text: 'Review requirements and outline approach', durationMinutes: 15 },
      { text: 'Execute primary implementation steps', durationMinutes: 20 },
      { text: 'Verify output and complete sign-off', durationMinutes: 10 }
    ],
    checklistItems: [
      'Initial setup and validation',
      'Execution deliverables',
      'Review and wrap-up'
    ],
    tags
  };
}

function translatePriorityLabel(priority: string | null | undefined, langCode: string): string {
  const keyMap: Record<string, string> = {
    urgent: 'Urgent',
    high: 'High',
    medium: 'Medium',
    low: 'Low',
    none: 'None',
  };
  const key = keyMap[String(priority || 'none').toLowerCase()] || 'None';
  return translateAnalytics(langCode, key);
}

function localDashboardWidgetsFallback(
  safeTasks: any[],
  active: any[],
  completed: any[],
  overdue: any[],
  langCode: string = 'en',
) {
  const total = safeTasks.length;
  const compRate = total > 0 ? Math.round((completed.length / total) * 100) : 0;

  const overduePenalty = Math.min(30, overdue.length * 8);
  const completionBoost = Math.round((compRate / 100) * 35);
  const highPriorityActive = active.filter((t: any) => t.priority === 'urgent' || t.priority === 'high').length;
  const priorityBoost = Math.min(15, highPriorityActive * 3);
  const rawScore = Math.max(15, Math.min(98, 45 + completionBoost + priorityBoost - overduePenalty));
  const score = total === 0 ? 0 : rawScore;

  const focusAreas: string[] = [];
  if (overdue.length > 0) {
    focusAreas.push(
      translateAnalytics(
        langCode,
        'Clear {{count}} overdue deliverable(s) first to eliminate schedule drag and unblock downstream goals.',
        { count: overdue.length }
      )
    );
  }
  if (highPriorityActive > 0) {
    focusAreas.push(
      translateAnalytics(
        langCode,
        'Protect morning focus blocks for {{count}} urgent/high priority task(s) before handling routine messages.',
        { count: highPriorityActive }
      )
    );
  }
  const unassignedDate = active.filter((t: any) => !t.dueDate).length;
  if (unassignedDate > 0) {
    focusAreas.push(
      translateAnalytics(
        langCode,
        'Add target due dates to {{count}} unscheduled active task(s) so workload stays visible on the timeline.',
        { count: unassignedDate }
      )
    );
  }
  if (focusAreas.length < 3) {
    focusAreas.push(
      translateAnalytics(
        langCode,
        'Finish the remaining checklist items on near-complete active deliverables to capture quick momentum wins.'
      )
    );
  }
  if (focusAreas.length < 4) {
    focusAreas.push(
      translateAnalytics(
        langCode,
        'Maintain steady daily closure cadence across {{count}} active task(s) and review completed milestones weekly.',
        { count: active.length }
      )
    );
  }

  const sortedActive = [...active].sort((a: any, b: any) => {
    const isOverdueA = overdue.some((o: any) => o.id === a.id) ? 1 : 0;
    const isOverdueB = overdue.some((o: any) => o.id === b.id) ? 1 : 0;
    if (isOverdueA !== isOverdueB) return isOverdueB - isOverdueA;
    const prioWeight: Record<string, number> = { urgent: 4, high: 3, medium: 2, low: 1, none: 0 };
    const pA = prioWeight[a.priority] || 0;
    const pB = prioWeight[b.priority] || 0;
    if (pA !== pB) return pB - pA;
    if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return 0;
  });

  const nextTasks = sortedActive.slice(0, 5).map((t: any) => {
    const isOv = overdue.some((o: any) => o.id === t.id);
    const prio = translatePriorityLabel(t.priority, langCode);
    const project = t.projectName ? ` · ${t.projectName}` : '';
    const date = t.dueDate ? ` · ${t.dueDate}` : '';
    const reason = isOv
      ? translateAnalytics(
          langCode,
          'Overdue since {{date}} ({{priority}} priority{{project}}). Dedicate an uninterrupted 45-minute sprint right now to close or re-scope its remaining steps.',
          { date: t.dueDate || '—', priority: prio, project }
        )
      : (t.priority === 'urgent' || t.priority === 'high')
        ? translateAnalytics(
            langCode,
            'High-leverage active deliverable ({{priority}} priority{{date}}{{project}}). Execute this during your peak energy block before routine admin work.',
            { priority: prio, date, project }
          )
        : translateAnalytics(
            langCode,
            'Open backlog candidate ({{priority}} priority{{date}}{{project}}). Finish its first milestone or add checklist steps today so it stays in motion.',
            { priority: prio, date, project }
          );
    return { id: String(t.id), reason };
  });

  const bottleneckCandidates = overdue.length > 0
    ? overdue
    : active.filter((t: any) => t.priority === 'urgent' || t.priority === 'high' || !t.dueDate);

  const bottlenecks = bottleneckCandidates.slice(0, 4).map((t: any) => {
    const isOv = overdue.some((o: any) => o.id === t.id);
    const prio = translatePriorityLabel(t.priority, langCode);
    return {
      id: String(t.id),
      reason: isOv
        ? translateAnalytics(
            langCode,
            'Task "{{title}}" is overdue{{date}} ({{priority}} priority). Timeline drift pushes downstream milestones back and lowers delivery predictability.',
            { title: t.title, date: t.dueDate ? ` (${t.dueDate})` : '', priority: prio }
          )
        : translateAnalytics(
            langCode,
            'Task "{{title}}" lacks a clear schedule window or is stalling at high priority ({{pct}}% sub-items done). Unclear scope drives procrastination.',
            { title: t.title, pct: 0 }
          ),
      suggestion: isOv
        ? translateAnalytics(
            langCode,
            'Split remaining work into 2 quick subtasks, resolve the blocking dependency today, and lock a firm target time.'
          )
        : translateAnalytics(
            langCode,
            'Set a concrete due date, define the next 10-minute step in its checklist, and review progress in your next session.'
          ),
    };
  });

  const contributors: string[] = [];
  if (completed.length > 0) {
    contributors.push(
      translateAnalytics(
        langCode,
        '{{count}} completed task(s) ({{pct}}% rate) contributed positively to momentum and lifted your baseline score.',
        { count: completed.length, pct: compRate }
      )
    );
  }
  const topCompletedHigh = completed.find((t: any) => t.priority === 'urgent' || t.priority === 'high');
  if (topCompletedHigh) {
    contributors.push(
      translateAnalytics(
        langCode,
        '"{{title}}" completed — closing urgent and high-priority items weighs heavily in your favor.',
        { title: topCompletedHigh.title }
      )
    );
  }
  if (overdue.length === 0 && active.length > 0) {
    contributors.push(
      translateAnalytics(langCode, 'Zero overdue tasks — every scheduled deadline is currently protected from timeline drift.')
    );
  }

  const penalties: string[] = [];
  for (const t of overdue.slice(0, 2)) {
    penalties.push(
      translateAnalytics(
        langCode,
        '"{{title}}" is overdue ({{date}}) — missed deadlines reduce predictability and score weight.',
        { title: t.title, date: t.dueDate || '—' }
      )
    );
  }
  if (overdue.length > 2) {
    penalties.push(
      translateAnalytics(
        langCode,
        '{{count}} more overdue task(s) require immediate triage or updated target dates.',
        { count: overdue.length - 2 }
      )
    );
  } else if (penalties.length === 0) {
    const stalledHigh = active.find((t: any) => t.priority === 'urgent' || t.priority === 'high');
    if (stalledHigh) {
      penalties.push(
        translateAnalytics(
          langCode,
          '"{{title}}" remains open at {{priority}} priority — resolve or break down its prerequisites.',
          { title: stalledHigh.title, priority: translatePriorityLabel(stalledHigh.priority, langCode) }
        )
      );
    } else {
      penalties.push(
        translateAnalytics(langCode, 'No severe penalties detected right now — keep closing prioritized tasks consistently.')
      );
    }
  }

  const summary = total === 0
    ? translateAnalytics(
        langCode,
        'No tasks logged yet. Add your first task with a priority and due date so AI can calculate your productivity score, surface bottlenecks, and build an execution plan.'
      )
    : `${translateAnalytics(
        langCode,
        'Productivity score stands at {{score}}/100 with {{compRate}}% completion across {{total}} tasks ({{completed}} done, {{active}} active).',
        { score, compRate, total, completed: completed.length, active: active.length }
      )} ${translateAnalytics(
        langCode,
        'Schedule pressure: {{overdue}} overdue items and {{unscheduled}} unscheduled tasks are competing with {{highPri}} urgent/high active priorities.',
        { overdue: overdue.length, unscheduled: unassignedDate, highPri: highPriorityActive }
      )}`;

  const projectDeliverables = active.filter((t: any) => t.projectName).length;
  const weeklySummary = total === 0
    ? translateAnalytics(
        langCode,
        'No task activity recorded yet. Complete or schedule a few tasks to generate a data-backed weekly recap.'
      )
    : [
        translateAnalytics(
          langCode,
          'Weekly Executive Recap: Tracked {{total}} tasks overall with {{completed}} completed ({{compRate}}% completion rate) and {{active}} currently active.',
          { total, completed: completed.length, compRate, active: active.length }
        ),
        translateAnalytics(
          langCode,
          'Workload & risk: {{overdue}} item(s) are past due, {{highPri}} carry urgent/high priority, and {{projects}} active task(s) are tied to structured projects.',
          { overdue: overdue.length, highPri: highPriorityActive, projects: projectDeliverables }
        ),
        translateAnalytics(
          langCode,
          'Next week plan: Close the oldest overdue deliverables within the first two days, schedule realistic due dates for unscheduled work, and guard peak energy hours for your top strategic goals.'
        ),
      ].join(' ');

  return {
    productivityScore: {
      score,
      summary,
      focusAreas: focusAreas.slice(0, 4),
      contributors,
      penalties,
    },
    nextTasks,
    bottlenecks,
    weeklySummary,
  };
}

router.post('/suggest-schedule', requireAuth, async (req: AuthRequest, res: Response) => {
  const { tasks: inputTasks, energyLevels } = req.body;
  const client = getOpenRouter();
  if (!client) {
    return res.json(localScheduleFallback(inputTasks, energyLevels));
  }

  try {
    const safeTasksStr = sanitize(JSON.stringify(inputTasks || []));
    const safeEnergy = sanitize(JSON.stringify(energyLevels || {}));

    const userDataResponse = await db.select()
      .from(tasks)
      .leftJoin(boards, eq(tasks.boardId, boards.id))
      .leftJoin(columns, eq(tasks.columnId, columns.id))
      .where(eq(boards.userId, req.userId!))
      .orderBy(desc(tasks.createdAt))
      .limit(200);

    const userData = {
      tasks: userDataResponse.map((row: any) => ({
        id: row.tasks.id,
        title: row.tasks.title,
        description: row.tasks.description || '',
        priority: row.tasks.priority,
        dueDate: row.tasks.dueDate || null,
        createdAt: row.tasks.createdAt,
        updatedAt: row.tasks.updatedAt,
        columnId: row.tasks.columnId,
        boardId: row.tasks.boardId,
        order: row.tasks.order,
        columnName: row.columns?.title || 'Unknown',
        boardName: row.boards?.name || 'Unknown'
      }))
    };

    const prompt = `You are a productivity AI assistant. Based on these tasks and energy levels, suggest an optimal daily schedule.

User's current tasks: ${JSON.stringify(userData.tasks.slice(0, 20))}
Tasks to schedule (JSON): ${safeTasksStr}
Energy levels: ${safeEnergy}

Respond with a JSON object like:
{
  "schedule": [
    { "time": "9:00 AM", "task": "task title", "reason": "why this time" }
  ],
  "tips": ["tip1", "tip2"],
  "insight": "one sentence overview"
}
Only respond with valid JSON, no markdown.`;

    const responseText = await generateContentWithRetry(prompt);
    const data = await extractJsonFromResponse(responseText);
    res.json(data);
  } catch (e) {
    console.warn('suggest-schedule upstream failure, returning fallback:', e);
    res.json(localScheduleFallback(inputTasks, energyLevels));
  }
});

router.post('/analyze-tasks', requireAuth, async (req: AuthRequest, res: Response) => {
  const { tasks: inputTasks } = req.body;
  const client = getOpenRouter();
  if (!client) {
    return res.json(localTaskAnalysisFallback(inputTasks));
  }

  try {
    const safeTasksStr = sanitize(JSON.stringify(inputTasks || []));
    const prompt = `Analyze the user's tasks and provide insights. Respond ONLY with a JSON object shaped like:
{
  "insights": ["insight 1", "insight 2"],
  "suggestions": ["suggestion 1", "suggestion 2"],
  "priorityOrder": ["task id or title 1", "task id or title 2"]
}
Tasks:
${safeTasksStr}`;

    const responseText = await generateContentWithRetry(prompt);
    const data = await extractJsonFromResponse(responseText);
    res.json(data);
  } catch (e) {
    console.warn('analyze-tasks upstream failure, returning fallback:', e);
    res.json(localTaskAnalysisFallback(inputTasks));
  }
});

router.post('/generate-subtasks', requireAuth, async (req: AuthRequest, res: Response) => {
  const title = sanitize(req.body.title || '');
  const description = sanitize(req.body.description || '');
  if (!title) {
    return res.status(400).json({ error: 'Task title required' });
  }

  const client = getOpenRouter();
  if (!client) {
    return res.json(localSubtasksFallback(title, description));
  }

  try {
    const prompt = `Break this task into clear, actionable subtasks:
Title: ${title}
Description: ${description}

Respond with JSON:
{
  "subtasks": ["subtask1", "subtask2", "subtask3", "subtask4", "subtask5"],
  "estimatedHours": 3,
  "difficulty": "medium"
}
Only respond with valid JSON, no markdown.`;

    const responseText = await generateContentWithRetry(prompt);
    const data = await extractJsonFromResponse(responseText);
    res.json(data);
  } catch (e) {
    console.warn('generate-subtasks upstream failure, returning fallback:', e);
    res.json(localSubtasksFallback(title, description));
  }
});

router.post('/daily-plan', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const client = getOpenRouter();
    if (!client) {
      return res.status(503).json({
        error: 'AI service is currently unavailable. Please set up your OPENROUTER_API_KEY.'
      });
    }

    const { tasks: inputTasks, date } = req.body;
    if (!Array.isArray(inputTasks)) {
      return res.status(400).json({ error: 'Tasks array is required' });
    }

    const safeTasksStr = sanitize(JSON.stringify(inputTasks || []));
    const safeDate = sanitize(date || new Date().toDateString());

    // Get user's data for context
    const userDataResponse = await db.select()
      .from(tasks)
      .leftJoin(boards, eq(tasks.boardId, boards.id))
      .leftJoin(columns, eq(tasks.columnId, columns.id))
      .where(eq(boards.userId, req.userId!))
      .orderBy(desc(tasks.createdAt))
      .limit(200);

    const userData = {
      tasks: userDataResponse.map((row: any) => ({
        id: row.tasks.id,
        title: row.tasks.title,
        description: row.tasks.description || '',
        priority: row.tasks.priority,
        dueDate: row.tasks.dueDate || null,
        createdAt: row.tasks.createdAt,
        updatedAt: row.tasks.updatedAt,
        columnId: row.tasks.columnId,
        boardId: row.tasks.boardId,
        order: row.tasks.order,
        columnName: row.columns?.title || 'Unknown',
        boardName: row.boards?.name || 'Unknown'
      }))
    };

    const prompt = `Create a motivating and practical daily plan for ${safeDate}:

User's current tasks: ${JSON.stringify(userData.tasks.slice(0, 20))}  // Limit to first 20 tasks
Tasks available: ${safeTasksStr}

Respond with JSON:
{
  "greeting": "motivating morning message",
  "plan": [
    { "period": "Morning (9-12)", "focus": "what to work on", "tasks": ["task1"] },
    { "period": "Afternoon (12-17)", "focus": "what to work on", "tasks": ["task2"] },
    { "period": "Evening (17-20)", "focus": "wrap up", "tasks": [] }
  ],
  "motivation": "encouraging quote or tip",
  "priorityAlert": "most urgent task to handle first or null"
}
Only respond with valid JSON, no markdown.`;

    const responseText = await generateContentWithRetry(prompt);

    try {
      const data = await extractJsonFromResponse(responseText);
      res.json(data);
    } catch (parseError) {
      console.error('Failed to parse response for daily-plan:', parseError);
      return res.status(500).json({ error: 'Failed to parse AI response. Please try again.' });
    }
  } catch (e) {
    console.error('AI request failed for daily-plan:', e);
    res.status(500).json({ error: 'AI request failed. Please try again.' });
  }
});

function cleanReplyText(text: string): string {
  return text
    .replace(/```(?:json)?\s*[\s\S]*?```/g, '') // drop stray code fences
    .replace(/```/g, '')
    .replace(/\*\*|__/g, '')
    .replace(/\*|_/g, '')
    // Keep the model's line breaks (short lists read better), collapse the rest.
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function defaultReplyFor(action: string): string {
  switch (action) {
    case 'create': return 'Done — creating that task now.';
    case 'delete': return 'Okay — looking for that task to remove.';
    case 'move': return 'Okay — moving that task now.';
    case 'update': return 'Okay — updating that task now.';
    case 'update_note': return 'Okay — updating that note now.';
    case 'create_note': return 'Done — creating that note now.';
    case 'delete_note': return 'Okay — looking for that note to remove.';
    case 'complete': return 'Okay — updating that task now.';
    case 'open_page': return 'Opening that page.';
    case 'batch': return 'Done — applying those changes.';
    case 'show_overdue': return 'Here are your overdue tasks.';
    case 'clear_completed': return 'Here are the completed tasks I can clear.';
    case 'find_duplicates': return 'Here are the duplicate tasks I found.';
    case 'summarize': return 'Here is your board summary.';
    default: return 'Let me rephrase that — what would you like to do?';
  }
}

function localChatFallback(
  message: string,
  context: { tasks?: any[]; notes?: any[]; columns?: any[] } | undefined,
  calendar?: { todayStr: string; tasksToday: any[]; eventsToday: any[] },
) {
  const m = message.toLowerCase();
  const tasks = context?.tasks || [];
  const notes = context?.notes || [];
  const columns = context?.columns || [];
  const firstColumn = columns[0];
  const quotedTitle = message.match(/["“]([^"”]+)["”]/);
  const quoted = quotedTitle ? quotedTitle[1] : null;
  const refNoteMatch = message.match(/\[Referenced note:\s*"([^"]+)"(?:\s*\(id:\s*([^)]+)\))?\]/i);
  const refTaskMatch = message.match(/\[Referenced task:\s*"([^"]+)"(?:\s*\(id:\s*([^)]+)\))?\]/i);

  if (/\bcalendar\b/.test(m) && /(today|tonight|what|show|list|have|on|schedule|events?)/.test(m)) {
    if (calendar) {
      const parts: string[] = [];
      const { tasksToday, eventsToday, todayStr } = calendar;
      if (tasksToday.length === 0 && eventsToday.length === 0) {
        parts.push(`Nothing is scheduled for today (${todayStr}).`);
      }
      if (tasksToday.length > 0) {
        parts.push(`Tasks due today: ${tasksToday.map((t: any) => `"${t.title}"${t.dueTime ? ` at ${t.dueTime}` : ''}`).join(', ')}.`);
      }
      if (eventsToday.length > 0) {
        parts.push(`Calendar events today: ${eventsToday.map((ev: any) => `"${ev.title}"${ev.startTime ? ` at ${ev.startTime}` : ''}`).join(', ')}.`);
      }
      return { action: 'chat', message: parts.join(' ') + ' (The AI service is busy — this is a live snapshot of your calendar.)' };
    }
    return { action: 'chat', message: 'I can see your calendar, but the AI service is busy right now. Try again in a few seconds.' };
  }

  if (/\boverdue\b/.test(m)) {
    const today = calendar?.todayStr || new Date().toISOString().slice(0, 10);
    const overdueTasks = tasks.filter((t: any) => {
      const col = columns.find((c: any) => c.id === t.columnId);
      if (/done|completed|finish/i.test(col?.title || '')) return false;
      return t.dueDate && String(t.dueDate) < today;
    });
    const count = overdueTasks.length;
    const names = overdueTasks.slice(0, 5).map((t: any) => `"${t.title}"`).join(', ');
    return {
      action: 'show_overdue',
      data: { taskTitles: overdueTasks.slice(0, 10).map((t: any) => t.title) },
      message: count === 0
        ? 'You have no overdue tasks — everything is on track.'
        : `You have ${count} overdue task${count === 1 ? '' : 's'}${count > 0 ? `: ${names}` : ''}${count > 5 ? ` and ${count - 5} more` : ''}.`,
    };
  }
  if (/\bduplicates?\b/.test(m) && /(find|remove|delete|check)/.test(m)) return { action: 'find_duplicates' };
  if (/(clear|delete|remove).*\b(completed|done|finished)\b/.test(m)) return { action: 'clear_completed' };
  if (/\b(summary|summarize|overview|how many)\b/.test(m)) return { action: 'summarize' };

  if (/(create|add|make|new)\b.*\btask\b/.test(m)) {
    const inlineTitle = message
      .replace(/^(please\s+)?(create|add|make|new)\s+(a|an\s+)?task\s*(called|named|titled)?\s*["']?[-:：]?\s*/i, '')
      .replace(/[.!?]+$/, '')
      .trim();
    return {
      action: 'create',
      data: {
        title: quoted || (inlineTitle.length >= 2 && inlineTitle.length <= 80 ? inlineTitle : 'New task'),
        description: '',
        priority: m.includes('urgent') ? 'urgent' : m.includes('high') ? 'high' : m.includes('low') ? 'low' : 'medium',
        columnName: firstColumn?.title || null,
      },
      message: 'Creating that task for you now.',
    };
  }

  if (/\b(delete|remove)\b.*\btask\b/.test(m)) {
    const inlineTask = message
      .replace(/^(please\s+)?(delete|remove)\b.*\btask\b\s*/i, '')
      .replace(/[.!?]+$/, '')
      .trim()
      .split(' ')
      .slice(0, 6)
      .join(' ');
    return {
      action: 'delete',
      data: { taskTitle: quoted || inlineTask || 'that task' },
      message: 'Looking for that task to remove.',
    };
  }

  if (/\bmove\b.*\bto\b/.test(m)) {
    const target = (m.match(/\bto\s+([a-z][a-z ]{1,30})/) || [])[1]?.trim();
    return {
      action: 'move',
      data: { taskTitle: quoted || 'task', targetColumnName: target || null },
      message: 'Moving that task now.',
    };
  }

  if (refNoteMatch || /\b(update|fix|change|edit|modify)\b.*\bnote\b/i.test(m)) {
    const matchedNote = refNoteMatch
      ? notes.find((n: any) => String(n.id) === String(refNoteMatch[2]) || String(n.title).toLowerCase() === refNoteMatch[1].toLowerCase())
      : notes.find((n: any) => n.title && m.includes(String(n.title).toLowerCase()));
    const noteMatch = refNoteMatch?.[1] || matchedNote?.title || (message.match(/\bnote\s+["“]?([^"”]+)["”]?/i) || [])[1] || quoted || 'note';
    const replaceMatch = message.match(/\b(?:to|into|with)\s+["“]?(.+?)["”]?\s*$/i);
    return {
      action: 'update_note',
      data: {
        noteId: matchedNote?.id || refNoteMatch?.[2] || undefined,
        noteTitle: noteMatch.trim(),
        content: replaceMatch ? replaceMatch[1].trim() : undefined,
      },
      message: `Updating note "${noteMatch.trim()}".`,
    };
  }

  if (refTaskMatch || /\b(update|fix|change|edit|modify)\b.*\btask\b/i.test(m)) {
    const matchedTask = refTaskMatch
      ? tasks.find((t: any) => String(t.id) === String(refTaskMatch[2]) || String(t.title).toLowerCase() === refTaskMatch[1].toLowerCase())
      : tasks.find((t: any) => t.title && m.includes(String(t.title).toLowerCase()));
    const taskMatch = refTaskMatch?.[1] || matchedTask?.title || (message.match(/\btask\s+["“]?([^"”]+)["”]?/i) || [])[1] || quoted || 'task';
    const replaceMatch = message.match(/\b(?:to|into|with)\s+["“]?(.+?)["”]?\s*$/i);
    return {
      action: 'update',
      data: {
        taskId: matchedTask?.id || refTaskMatch?.[2] || undefined,
        taskTitle: taskMatch.trim(),
        description: replaceMatch ? replaceMatch[1].trim() : undefined,
      },
      message: `Updating task "${taskMatch.trim()}".`,
    };
  }

  if (/\b(priority|prioriti[sz]e)\b/.test(m)) {
    return { action: 'update', data: {}, message: 'Updating that task priority now.' };
  }

  if (/^(hey|hi|hello|yo|hiya|good\s+(morning|afternoon|evening))\b/.test(m)) {
    return {
      action: 'chat',
      message: `Hey! I'm Planora, but the AI service is temporarily unreachable — this is an automated reply. I can still show overdue tasks, summarize your board, or find duplicates offline. Otherwise, try again in a few seconds.`,
    };
  }

  const openCount = tasks.filter((t: any) => {
    const col = columns.find((c: any) => c.id === t.columnId);
    return !t.completed && !/done|completed|finish/i.test(col?.title || '');
  }).length;
  return {
    action: 'chat',
    message: `I can't reach the AI service right now, so this is an automated snapshot instead: ${tasks.length} tasks on your board (${openCount} open, ${tasks.length - openCount} completed) across ${columns.length} columns. Try again in a few seconds.`,
  };
}

router.post('/assist', requireAuth, async (req: AuthRequest, res: Response) => {
  const { message, context, previous } = req.body ?? {};
  const { kind, projectId } = context ?? {};
  if (!['task', 'note', 'project'].includes(kind) || typeof message !== 'string' ||
      !message.trim() || message.length > 2000 || JSON.stringify(req.body).length > 80000 ||
      ((kind === 'project' || projectId != null) && (!Number.isSafeInteger(projectId) || projectId < 1))) {
    return res.status(400).json({ error: 'Check the request and try again with less content.' });
  }
  try {
    const user = await requirePremiumTier(req, res);
    if (!user) return;
    let editable = true;
    if (projectId != null) {
      const [access] = await db.select({ owner: projects.ownerId, role: projectMembers.role })
        .from(projects)
        .leftJoin(projectMembers, and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, user.id)))
        .where(eq(projects.id, projectId)).limit(1);
      if (!access || (access.owner !== user.id && !access.role)) {
        return res.status(403).json({ error: 'You no longer have access to this project.' });
      }
      editable = access.owner === user.id || ['edit', 'full edit', 'admin'].includes(access.role ?? '');
    }
    const client = getOpenRouter();
    if (!client) return res.status(503).json({ error: 'AI is not configured on this server.' });
    // No shared response cache, global chat history, or tool calls for private editor content.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await client.chat.completions.create({
          model: modelForAttempt(attempt),
          temperature: 0.2,
          max_tokens: 3000,
          messages: [
            { role: 'system', content: assistantInstructions(kind, editable) },
            { role: 'user', content: JSON.stringify({ context, previous, request: message.trim() }) },
          ],
        }, { timeout: 25000, maxRetries: 0 });
        const choice = response.choices[0];
        if (choice?.finish_reason === 'length') continue;
        return res.json(parseAssistantReply(choice?.message.content ?? '', editable));
      } catch {
        // A different model may be available or produce a complete JSON reply.
      }
    }
    return res.status(502).json({ error: 'AI could not provide a complete response. Please try again.' });
  } catch {
    return res.status(500).json({ error: 'Could not check access to the assistant.' });
  }
});

router.post('/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  const { message, context, history, attachments } = req.body;
  if (!message || typeof message !== 'string') {
    return res.status(400).json({ error: 'Message is required' });
  }

  let userData: { tasks: any[] } = { tasks: [] };
  try {
    const userDataResponse = await db
      .select({
        tasks: {
          id: tasks.id,
          boardId: tasks.boardId,
          columnId: tasks.columnId,
          title: tasks.title,
          description: tasks.description,
          priority: tasks.priority,
          dueDate: tasks.dueDate,
          dueTime: tasks.dueTime,
          completed: tasks.completed,
          completedAt: tasks.completedAt,
          createdAt: tasks.createdAt,
          updatedAt: tasks.updatedAt,
          order: tasks.order,
        },
        boards: { id: boards.id, name: boards.name, userId: boards.userId },
        columns: { id: columns.id, title: columns.title },
      })
      .from(tasks)
      .leftJoin(boards, eq(tasks.boardId, boards.id))
      .leftJoin(columns, eq(tasks.columnId, columns.id))
      .where(eq(boards.userId, req.userId!))
      .orderBy(desc(tasks.createdAt))
      .limit(200);

    userData = {
      tasks: userDataResponse.map((row: any) => ({
        id: row.tasks.id,
        title: row.tasks.title,
        description: row.tasks.description || '',
        priority: row.tasks.priority,
        dueDate: row.tasks.dueDate || null,
        dueTime: row.tasks.dueTime || null,
        completed: Boolean(row.tasks.completed),
        completedAt: row.tasks.completedAt || null,
        createdAt: row.tasks.createdAt,
        updatedAt: row.tasks.updatedAt,
        columnId: row.tasks.columnId,
        boardId: row.tasks.boardId,
        order: row.tasks.order,
        columnName: row.columns?.title || 'Unknown',
        boardName: row.boards?.name || 'Unknown'
      }))
    };
  } catch (dbErr: any) {
    console.error('AI chat context query failed:', dbErr?.message || dbErr);
    userData = { tasks: [] };
  }

  const localDateKey = (d: Date) => {
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return local.toISOString().split('T')[0];
  };
  const todayStr = localDateKey(new Date());
  const maxDate = new Date();
  maxDate.setDate(maxDate.getDate() + 7);
  const maxDateStr = localDateKey(maxDate);

  // Pull the rest of the user's data — goals, habits, notes, projects — plus a
  // computed insights snapshot so the assistant can answer about anything.
  let extraData: { goals: any[]; habits: any[]; notes: any[]; projects: any[] } = { goals: [], habits: [], notes: [], projects: [] };
  try {
    const [goalRows, habitRows, noteRows, projectRows] = await Promise.all([
      db.select().from(goals).where(eq(goals.userId, req.userId!)).limit(200),
      db.select().from(habits).where(eq(habits.userId, req.userId!)).limit(200),
      db.select().from(notes).where(eq(notes.userId, req.userId!)).limit(200),
      db.select().from(projects).where(eq(projects.ownerId, req.userId!)).limit(100),
    ]);
    extraData = { goals: goalRows, habits: habitRows, notes: noteRows, projects: projectRows };
  } catch (extraErr) {
    console.error('AI chat extra context query failed:', extraErr);
  }

  const doneTasks = userData.tasks.filter((t: any) => t.completed);
  const openCount = userData.tasks.length - doneTasks.length;
  const overdueCount = userData.tasks.filter((t: any) => t.dueDate && t.dueDate < todayStr && !t.completed).length;
  const completionPct = userData.tasks.length > 0 ? Math.round((doneTasks.length / userData.tasks.length) * 100) : 0;
  const userDataLines: string[] = [];
  if (extraData.goals.length > 0) {
    userDataLines.push(`Goals (${extraData.goals.length}): ${extraData.goals.map((g: any) => `"${g.title}" ${g.progress}/${g.target} ${g.unit}${g.completed ? ' (completed)' : ''}`).join('; ')}`);
  } else {
    userDataLines.push('Goals: none');
  }
  if (extraData.habits.length > 0) {
    userDataLines.push(`Habits (${extraData.habits.length}): ${extraData.habits.map((h: any) => `"${h.title}" streak ${h.streak} day(s)`).join('; ')}`);
  } else {
    userDataLines.push('Habits: none');
  }
  if (extraData.notes.length > 0) {
    userDataLines.push(`Notes (${extraData.notes.length}): ${extraData.notes.slice(0, 10).map((n: any) => `"${n.title}"`).join(', ')}`);
  }
  if (extraData.projects.length > 0) {
    userDataLines.push(`Projects (${extraData.projects.length}): ${extraData.projects.filter((p: any) => !p.archived).map((p: any) => `"${p.name}"`).join(', ')}`);
  }
  userDataLines.push(`Insights: ${userData.tasks.length} tasks total (${openCount} open, ${doneTasks.length} completed, ${overdueCount} overdue), completion rate ${completionPct}%.`);

  // Build a compact calendar snapshot: tasks with due dates (with times) plus
  // connected Google Calendar events, for today and the next 7 days.
  let calendarData: { connected: boolean; events: Array<{ title: string; startDate: string | null; endDate: string | null; startTime: string | null; endTime: string | null; allDay: boolean }> } = { connected: false, events: [] };
  try {
    calendarData = await getCalendarEventsForAI(req.userId!);
  } catch (calErr) {
    console.error('AI calendar context fetch failed:', calErr);
  }
  const todayTasks = userData.tasks.filter((t: any) => t.dueDate === todayStr);
  const upcomingTasks = userData.tasks.filter((t: any) => t.dueDate && t.dueDate > todayStr && t.dueDate <= maxDateStr);
  const todayEvents = calendarData.events.filter(ev => ev.startDate === todayStr);
  const upcomingEvents = calendarData.events.filter(ev => ev.startDate && ev.startDate > todayStr && ev.startDate <= maxDateStr);
  const fmtTime = (t: string | null) => (t ? ` at ${t}` : '');
  const calendarLines: string[] = [`Today's date: ${todayStr}`];
  if (todayTasks.length === 0 && todayEvents.length === 0) {
    calendarLines.push('Calendar today: nothing scheduled.');
  } else {
    if (todayTasks.length > 0) {
      calendarLines.push(`Tasks due today: ${todayTasks.map((t: any) => `"${t.title}"${fmtTime(t.dueTime)}${t.priority && t.priority !== 'none' ? ` (${t.priority})` : ''}`).join('; ')}`);
    }
    if (todayEvents.length > 0) {
      calendarLines.push(`Google Calendar events today: ${todayEvents.map((ev: any) => `"${ev.title}"${ev.startTime ? ` ${ev.startTime}${ev.endTime ? `-${ev.endTime}` : ''}` : ' (all day)'}`).join('; ')}`);
    }
  }
  if (upcomingTasks.length > 0) {
    calendarLines.push(`Tasks due in the next 7 days: ${upcomingTasks.map((t: any) => `"${t.title}" on ${t.dueDate}${fmtTime(t.dueTime)}`).join('; ')}`);
  }
  if (upcomingEvents.length > 0) {
    calendarLines.push(`Google Calendar events in the next 7 days: ${upcomingEvents.map((ev: any) => `"${ev.title}" on ${ev.startDate}${ev.startTime ? ` ${ev.startTime}` : ''}`).join('; ')}`);
  }

  const contextTasks = Array.isArray(context?.tasks) ? context.tasks : [];
  const mergedTasks = userData.tasks.length > 0 ? userData.tasks.map((t: any) => {
    const cTask = contextTasks.find((ct: any) => String(ct.id) === String(t.id) || (ct.title && ct.title === t.title));
    return cTask ? { ...t, subtasks: cTask.subtasks, checklists: cTask.checklists, labels: cTask.labels } : t;
  }) : contextTasks;
  const clientNotes = Array.isArray(context?.notes) ? context.notes : [];
  const promptNotes = clientNotes.length > 0
    ? clientNotes.slice(0, 25).map((n: any) => ({
        id: n.id,
        title: n.title,
        content: (n.description || n.content || '').slice(0, 800),
        color: n.color,
        subtasks: (n.subtasks || []).slice(0, 15),
        checklists: (n.checklists || []).slice(0, 8),
      }))
    : extraData.notes.slice(0, 25).map((n: any) => ({
        id: n.id,
        title: n.title,
        content: (n.content || '').slice(0, 800),
        color: n.color,
      }));

  // Files attached in the chat composer: text files arrive with their content
  // (already trimmed client-side), other files by name and type only.
  const attachmentList: Array<{ name: string; type: string; text?: string }> = Array.isArray(attachments)
    ? attachments.slice(0, 5).map((a: any) => ({
        name: String(a?.name || 'file').replace(/[<>]/g, '').slice(0, 120),
        type: String(a?.type || '').slice(0, 80),
        text: typeof a?.text === 'string' ? a.text.slice(0, 12000) : undefined,
      }))
    : [];
  const attachmentBlock = attachmentList.length
    ? '\n\nThe user attached these files:\n' + attachmentList.map(a => a.text
        ? `--- ${a.name} (${a.type || 'text'}) ---\n${a.text}\n--- end of ${a.name} ---`
        : `- ${a.name} (${a.type || 'unknown type'}; contents not readable as text, answer from the name and the user's message)`).join('\n')
    : '';
  const safeMessage = sanitize(message) + attachmentBlock;

  // Prompt task list: prefer the client's tasks (their ids are the ones the app
  // deep-links with), compacted so more of the board fits in the context.
  const contextColumns: Array<{ id: string; title: string }> = Array.isArray(context?.columns) ? context.columns : [];
  const columnTitleById = new Map(contextColumns.map((c: any) => [String(c.id), String(c.title)]));
  const promptTasks = (contextTasks.length > 0 ? contextTasks : mergedTasks).slice(0, 80).map((t: any) => ({
    id: t.id,
    title: t.title,
    column: columnTitleById.get(String(t.columnId)) || t.columnName || undefined,
    priority: t.priority && t.priority !== 'none' ? t.priority : undefined,
    dueDate: t.dueDate || undefined,
    dueTime: t.dueTime || undefined,
    completed: t.completed ? true : undefined,
    description: t.description ? String(t.description).slice(0, 300) : undefined,
    subtasks: Array.isArray(t.subtasks) && t.subtasks.length ? t.subtasks.slice(0, 10) : undefined,
    checklists: Array.isArray(t.checklists) && t.checklists.length ? t.checklists.slice(0, 5) : undefined,
  }));
  const promptProjects = extraData.projects
    .filter((p: any) => !p.archived)
    .slice(0, 40)
    .map((p: any) => ({ id: p.id, name: p.name }));

  const systemPrompt = `You are Planora, the built-in assistant of the Planora planner app. You help the user plan, organise and act on their tasks, notes, projects, goals, habits and calendar.

HOW TO REPLY
Reply with ONE JSON object and nothing else (no code fences, no prose outside it). Every object has a "message": a short, friendly, plain-text answer (no markdown; use plain line breaks for short lists) telling the user what you did or answering them. Every object may also have "suggestions": up to 3 short follow-up requests (max 60 characters each, written as the user would type them) that make sense as the next step.

THE APP (so you can point the user to the right place)
Dashboard (overview and widgets), Tasks (kanban board of tasks with columns, subtasks, checklists, due dates), Notes (note board), Projects (groups of tasks/notes with a conversation), Calendar (due dates and Google Calendar events), Insights (productivity stats), Templates, Documents, Collaboration, Organizations, Support, Pricing (plans) and Settings.

ACTIONS (use the ids from the data below whenever the item exists)
{"action":"create","title":"...","description":"","priority":"none|low|medium|high|urgent","dueDate":"YYYY-MM-DD","dueTime":"HH:MM","columnName":"To Do","message":"..."}
{"action":"update","taskId":"id","taskTitle":"current title","newTitle":"optional","description":"optional","priority":"optional","dueDate":"optional","dueTime":"optional","subtasks":[{"title":"Step","completed":false}],"checklists":[{"title":"Checklist","items":[{"text":"Item","completed":false}]}],"message":"..."}
{"action":"complete","taskId":"id","taskTitle":"title","completed":true,"message":"..."}
{"action":"move","taskId":"id","taskTitle":"title","targetColumnName":"Done","message":"..."}
{"action":"delete","taskId":"id","taskTitle":"title","message":"..."}
{"action":"create_note","title":"...","content":"...","message":"..."}
{"action":"update_note","noteId":"id","noteTitle":"current title","newTitle":"optional","content":"optional full new content","color":"#hex","subtasks":[...],"checklists":[...],"message":"..."}
{"action":"delete_note","noteId":"id","noteTitle":"title","message":"..."}
{"action":"open_page","page":"dashboard|tasks|notes|projects|calendar|insights|templates|documents|collaboration|organizations|support|pricing|settings","message":"..."}
{"action":"batch","actions":[ ...two to ten of the action objects above... ],"message":"..."}
{"action":"show_overdue","message":"..."}
{"action":"clear_completed","message":"..."}
{"action":"find_duplicates","message":"..."}
{"action":"summarize","message":"..."}
{"action":"chat","message":"your answer","refs":[{"type":"task|note|project","id":"id"}]}

RULES
- Questions and conversation use "chat". When your answer talks about specific tasks, notes or projects, list them in "refs" (max 8) with their ids so the user can open them.
- Use "batch" when the user asks for several changes at once (e.g. "break this into 3 tasks", "mark all of these done").
- To edit a task or note, start from its current content below, apply only what was asked and keep everything else. Only include fields that change.
- If the message contains [Referenced task: "..." (id: X)] or [Referenced note: ...], that item is the target.
- Never invent items. If the target is ambiguous or missing, use "chat", say what you found and ask which one.
- Resolve relative dates ("tomorrow", "next friday") against today's date below and always output YYYY-MM-DD.
- Pick columnName from the available columns; default to the first one.
- You already have the user's data below. Never say you cannot see it.
- Be concise, specific and encouraging. Prefer concrete next steps over generic advice. Act instead of describing how the user could do it themselves.
- Deleting is always confirmed by the user in the app, so use the delete actions directly when asked; never delete something the user did not ask to delete.
- When the user asks where something is or how to do something in the app, answer briefly and add an "open_page" action (or a batch containing it) for the page that does it.

DATA
Available columns: ${contextColumns.map((c: any) => c.title).join(', ') || 'none'}
Tasks (${promptTasks.length}): ${JSON.stringify(promptTasks)}
Notes: ${JSON.stringify(promptNotes)}
Projects: ${JSON.stringify(promptProjects)}
Snapshot:
${userDataLines.join('\n')}
Calendar:
${calendarLines.join('\n')}`.trim();

  // Recent turns of this conversation so follow-ups ("make it high priority",
  // "and the other one?") resolve correctly.
  const historyMessages: Array<{ role: 'user' | 'assistant'; content: string }> = Array.isArray(history)
    ? history
        .filter((h: any) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string' && h.text.trim())
        .slice(-8)
        .map((h: any) => ({ role: h.role, content: sanitize(String(h.text)).slice(0, 1500) }))
    : [];

  let responseText = '';
  let aiOk = false;
  try {
    const client = getOpenRouter();
    if (client) {
      try {
        // Try up to 4 attempts across different free models so a single model's
        // rate limit or outage can't force the offline fallback reply.
        const maxAttempts = 4;
        for (let attempt = 0; attempt < maxAttempts && !aiOk; attempt++) {
          const model = modelForAttempt(attempt);
          try {
            const completion = await client.chat.completions.create({
              model,
              temperature: 0.3,
              max_tokens: 2000,
              messages: [
                { role: 'system', content: systemPrompt },
                ...historyMessages,
                { role: 'user', content: safeMessage }
              ],
            });
            responseText = completion?.choices?.[0]?.message?.content || '';
            aiOk = Boolean(responseText.trim());
            if (aiOk) {
              console.log(`AI chat succeeded with model ${model}`);
            } else {
              console.warn(`AI chat attempt ${attempt + 1}/${maxAttempts}: empty response from ${model}; trying next model.`);
            }
          } catch (err: any) {
            const status = err?.status || err?.error?.status;
            if (status === 429 || (status >= 500 && status <= 599)) {
              console.warn(`AI chat attempt ${attempt + 1}/${maxAttempts} failed (${status}) on ${model}; trying next model.`);
              if (attempt < maxAttempts - 1) {
                await delay(2500);
              }
            } else {
              throw err;
            }
          }
        }
      } catch (e: any) {
        console.error('AI chat upstream request failed:', e?.message || e);
      }
    } else {
      console.warn('OpenRouter not configured — using local chat fallback.');
    }
  } catch (e: any) {
    console.error('AI chat init failed:', e?.message || e);
  }

  let action = 'chat';
  let actionData: any = null;
  let reply = '';
  let parsed: any = null;

  if (aiOk) {
    try {
      parsed = await extractJsonFromResponse(responseText);
    } catch {
      parsed = null;
    }
    if (parsed && typeof parsed === 'object') {
      const knownActions = ['create', 'delete', 'move', 'update', 'complete', 'update_note', 'create_note', 'delete_note', 'open_page', 'batch', 'show_overdue', 'clear_completed', 'find_duplicates', 'summarize'];
      if (typeof parsed.action === 'string' && knownActions.includes(parsed.action)) {
        action = parsed.action;
        actionData = parsed;
      } else {
        action = 'chat';
        // Keep the item references a chat answer cites so the client can link them.
        if (Array.isArray(parsed.refs) && parsed.refs.length > 0) {
          actionData = { refs: parsed.refs.slice(0, 8) };
        }
      }
      reply = cleanReplyText(String(parsed.message ?? parsed.reply ?? parsed.answer ?? parsed.text ?? ''));
    }
    if (!reply) {
      reply = cleanReplyText(responseText);
    }
  }

  if (!reply) {
    if (aiOk && parsed) {
      reply = defaultReplyFor(action);
    } else {
      const fallback = localChatFallback(message, context, { todayStr, tasksToday: todayTasks, eventsToday: todayEvents });
      action = fallback.action;
      actionData = fallback.action === 'chat' ? null : fallback.data || null;
      reply = fallback.message || defaultReplyFor(fallback.action);
      console.warn('AI chat unavailable or empty — used local fallback:', action);
    }
  }

  try {
    await db.insert(aiRequests).values({
      userId: req.userId!,
      prompt: safeMessage,
      response: reply,
    });
  } catch (saveError) {
    console.error('Failed to save AI conversation:', saveError);
  }

  const automated = !aiOk;

  // Short follow-up prompts the client shows as one-click chips under the reply.
  const suggestions: string[] = aiOk && parsed && Array.isArray(parsed.suggestions)
    ? parsed.suggestions
        .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s: string) => cleanReplyText(s).slice(0, 80))
        .filter(Boolean)
        .slice(0, 3)
    : [];

  // Give cited projects their real name so the client can label the link.
  if (actionData?.refs && Array.isArray(actionData.refs)) {
    const projectNameById = new Map(extraData.projects.map((p: any) => [String(p.id), String(p.name || 'Project')]));
    actionData.refs = actionData.refs
      .filter((r: any) => r && typeof r === 'object' && (r.type === 'task' || r.type === 'note' || r.type === 'project') && r.id !== undefined && r.id !== null)
      .map((r: any) => (r.type === 'project' ? { type: 'project', id: String(r.id), title: projectNameById.get(String(r.id)) || r.title || 'Project' } : { type: r.type, id: String(r.id) }))
      .filter((r: any) => r.type !== 'project' || projectNameById.has(String(r.id)));
  }

  if (action === 'chat') {
    res.json({ action: 'chat', reply, automated, suggestions, ...(actionData?.refs?.length ? { data: { refs: actionData.refs } } : {}) });
  } else {
    res.json({ action, reply, data: actionData || {}, automated, suggestions });
  }
});

// Get conversation history
router.get('/chat-history', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 50, 1), 100);
    const offset = Math.max(parseInt(req.query.offset as string) || 0, 0);

    const history = await db
      .select({
        id: aiRequests.id,
        prompt: aiRequests.prompt,
        response: aiRequests.response,
        createdAt: aiRequests.createdAt,
      })
      .from(aiRequests)
      .where(eq(aiRequests.userId, req.userId!))
      .orderBy(aiRequests.createdAt)
      .limit(limit)
      .offset(offset);

    res.json({ history });
  } catch (e) {
    console.error('Failed to fetch AI chat history:', e);
    res.status(500).json({ error: 'Failed to fetch chat history' });
  }
});

// Delete conversation history
router.delete('/chat-history', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await db.delete(aiRequests).where(eq(aiRequests.userId, req.userId!));
    res.json({ message: 'Chat history cleared successfully' });
  } catch (e) {
    console.error('Failed to clear AI chat history:', e);
    res.status(500).json({ error: 'Failed to clear chat history' });
  }
});

router.post('/pro/weekly-schedule', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!(await requireProTier(req, res))) return;

    const client = getOpenRouter();
    if (!client) {
      return res.status(503).json({
        error: 'AI service is currently unavailable. Please set up your OPENROUTER_API_KEY.'
      });
    }

    const { tasks: inputTasks, userPreferences, availability } = req.body;

    if (!inputTasks || !Array.isArray(inputTasks) || !userPreferences || !availability) {
      return res.status(400).json({ error: 'Tasks, user preferences, and availability are required' });
    }

    // Get user's data for context
    const userDataResponse = await db.select()
      .from(tasks)
      .leftJoin(boards, eq(tasks.boardId, boards.id))
      .leftJoin(columns, eq(tasks.columnId, columns.id))
      .where(eq(boards.userId, req.userId!))
      .orderBy(desc(tasks.createdAt))
      .limit(200);

    const userData = {
      tasks: userDataResponse.map((row: any) => ({
        id: row.tasks.id,
        title: row.tasks.title,
        description: row.tasks.description || '',
        priority: row.tasks.priority,
        dueDate: row.tasks.dueDate || null,
        createdAt: row.tasks.createdAt,
        updatedAt: row.tasks.updatedAt,
        columnId: row.tasks.columnId,
        boardId: row.tasks.boardId,
        order: row.tasks.order,
        columnName: row.columns?.title || 'Unknown',
        boardName: row.boards?.name || 'Unknown'
      }))
    };

    const prompt = `As an advanced AI scheduler, create a detailed weekly schedule based on tasks, user preferences, and availability.

User's current tasks: ${JSON.stringify(userData.tasks.slice(0, 30))}  // Limit to first 30 tasks
User preferences: ${JSON.stringify(userPreferences)}
User availability: ${JSON.stringify(availability)}
Tasks: ${JSON.stringify(inputTasks)}

Generate a comprehensive weekly schedule that considers:
- Task priorities and deadlines
- Estimated time requirements
- User's peak performance hours
- Workload balancing across the week
- Optimal break scheduling
- Task dependencies and relationships

Respond with a detailed JSON object like:
{
  "weeklySchedule": {
    "monday": [
      { "startTime": "9:00", "endTime": "10:30", "task": "task title", "taskId": "id", "category": "work/focus/break", "confidence": 0.9 }
    ],
    "tuesday": [...],
    "wednesday": [...],
    "thursday": [...],
    "friday": [...],
    "saturday": [...],
    "sunday": [...]
  },
  "insights": {
    "peakFocusWindows": ["9AM-11AM", "2PM-4PM"],
    "recommendedBreakTimes": ["11AM-11:15AM", "3PM-3:15PM"],
    "workloadBalance": {"monday": 7, "tuesday": 8, "wednesday": 6, "thursday": 8, "friday": 5},
    "predictedCompletion": 0.85
  },
  "optimizationTips": [
    "Reschedule low-priority tasks to Tuesday for better focus",
    "Combine similar tasks on Thursday afternoon",
    "Take an extra break on Wednesday to maintain performance"
  ]
}`;

    const completion = await client.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: AI_MODEL,
      temperature: 0.6,
      max_tokens: 1500,
    });

    const responseText = completion.choices?.[0]?.message?.content || '';

    try {
      const data = await extractJsonFromResponse(responseText);
      res.json(data);
    } catch (parseError) {
      console.error('Failed to parse response for pro weekly schedule:', parseError);
      return res.status(500).json({ error: 'Failed to parse AI response. Please try again.' });
    }
  } catch (e) {
    console.error('Pro weekly schedule AI request failed:', e);
    res.status(500).json({ error: 'AI request failed. Please try again.' });
  }
});

router.post('/pro/dynamic-reschedule', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!(await requireProTier(req, res))) return;

    const client = getOpenRouter();
    if (!client) {
      return res.status(503).json({
        error: 'AI service is currently unavailable. Please set up your OPENROUTER_API_KEY.'
      });
    }

    const { currentSchedule, changes, newTask } = req.body;

    if (!currentSchedule || !changes) {
      return res.status(400).json({ error: 'Current schedule and changes are required' });
    }

    // Get user's data for context
    const userDataResponse = await db.select()
      .from(tasks)
      .leftJoin(boards, eq(tasks.boardId, boards.id))
      .leftJoin(columns, eq(tasks.columnId, columns.id))
      .where(eq(boards.userId, req.userId!))
      .orderBy(desc(tasks.createdAt))
      .limit(200);

    const userData = {
      tasks: userDataResponse.map((row: any) => ({
        id: row.tasks.id,
        title: row.tasks.title,
        description: row.tasks.description || '',
        priority: row.tasks.priority,
        dueDate: row.tasks.dueDate || null,
        createdAt: row.tasks.createdAt,
        updatedAt: row.tasks.updatedAt,
        columnId: row.tasks.columnId,
        boardId: row.tasks.boardId,
        order: row.tasks.order,
        columnName: row.columns?.title || 'Unknown',
        boardName: row.boards?.name || 'Unknown'
      }))
    };

    const prompt = `As an AI scheduler, adapt the current schedule based on the changes provided.

User's current tasks: ${JSON.stringify(userData.tasks.slice(0, 30))}  // Limit to first 30 tasks
Current schedule: ${JSON.stringify(currentSchedule)}
Changes: ${JSON.stringify(changes)}
New task (optional): ${newTask ? JSON.stringify(newTask) : 'None'}

Analyze the impact of these changes and generate an optimized rescheduled version that:
- Minimizes disruption to high-priority tasks
- Balances workload appropriately
- Maintains peak focus window alignment
- Considers dependencies between tasks
- Preserves important commitments

Respond with a JSON object like:
{
  "updatedSchedule": {
    "monday": [...],
    "tuesday": [...],
    // ... rest of week
  },
  "changesMade": [
    {"task": "task title", "originalTime": "10:00", "newTime": "11:00", "reason": "Conflicts with new meeting"}
  ],
  "impactAssessment": {
    "disruptionLevel": 0.3,
    "affectedTasks": 2,
    "workloadChange": {"monday": 0.2, "tuesday": -0.1}
  }
}`;

    const completion = await client.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: AI_MODEL,
      temperature: 0.6,
      max_tokens: 1200,
    });

    const responseText = completion.choices?.[0]?.message?.content || '';

    try {
      const data = await extractJsonFromResponse(responseText);
      res.json(data);
    } catch (parseError) {
      console.error('Failed to parse response for dynamic reschedule:', parseError);
      return res.status(500).json({ error: 'Failed to parse AI response. Please try again.' });
    }
  } catch (e) {
    console.error('Dynamic reschedule AI request failed:', e);
    res.status(500).json({ error: 'AI request failed. Please try again.' });
  }
});

function localInsightsFallback(allTasks: any[], productivityMetrics: any) {
  const total = allTasks.length;
  const completed = allTasks.filter((t: any) => t.columnName?.toLowerCase().includes('done')).length;
  const overdue = allTasks.filter((t: any) => t.dueDate && new Date(t.dueDate) < new Date() && !t.columnName?.toLowerCase().includes('done'));
  const compRate = total > 0 ? completed / total : 0.8;
  return {
    weeklyAnalysis: {
      completionRate: Math.round(compRate * 100) / 100,
      focusScore: Math.min(0.95, Math.round((0.55 + compRate * 0.4) * 100) / 100),
      burnoutRisk: overdue.length > 3 ? "moderate" : "low",
      peakProductivityHours: ["09:00-11:30", "14:00-16:00"],
      timeWasted: Math.round((overdue.length * 0.5 + 1.0) * 10) / 10,
    },
    monthlyOverview: {
      completedTasks: completed,
      missedDeadlines: overdue.length,
      efficiencyRating: Math.round(Math.max(0.6, Math.min(0.98, 0.7 + compRate * 0.25)) * 100) / 100,
      improvementPercentage: Math.max(5, Math.min(25, Math.round(compRate * 20))),
    },
    timeTracking: {
      totalScheduledHours: Math.max(10, Math.round(total * 1.5)),
      actualWorkedHours: Math.max(8, Math.round(completed * 1.2)),
      focusTimePercentage: 0.72,
      breakEffectiveness: 0.81,
    },
    predictions: {
      nextWeekCapacity: 0.88,
      deadlineRiskTasks: overdue.slice(0, 3).map((t: any) => String(t.id)),
      estimatedCompletionRate: Math.round(Math.max(0.7, compRate) * 100) / 100,
    },
    improvementSuggestions: [
      overdue.length > 0 ? `Prioritize clearing your ${overdue.length} overdue task${overdue.length > 1 ? 's' : ''} during high-energy morning hours.` : 'Maintain momentum by batching related admin and planning tasks.',
      'Protect a 90-minute deep work block each morning without context switching.',
      'Schedule regular 5-10 minute reset breaks to keep cognitive stamina high throughout the afternoon.'
    ]
  };
}

router.post('/pro/insights-analysis', requireAuth, async (req: AuthRequest, res: Response) => {
  let allTasks: any[] = [];
  let productivityMetrics: any = {};
  try {
    let { tasksHistory, scheduleAdherence, productivityMetrics: inputMetrics } = req.body;
    productivityMetrics = inputMetrics || {};

    // Get user's data for context
    const userDataResponse = await db.select()
      .from(tasks)
      .leftJoin(boards, eq(tasks.boardId, boards.id))
      .leftJoin(columns, eq(tasks.columnId, columns.id))
      .where(eq(boards.userId, req.userId!))
      .orderBy(desc(tasks.createdAt))
      .limit(200);

    allTasks = userDataResponse.map((row: any) => ({
      id: row.tasks.id,
      title: row.tasks.title,
      description: row.tasks.description || '',
      priority: row.tasks.priority,
      dueDate: row.tasks.dueDate || null,
      createdAt: row.tasks.createdAt,
      updatedAt: row.tasks.updatedAt,
      columnId: row.tasks.columnId,
      boardId: row.tasks.boardId,
      order: row.tasks.order,
      columnName: row.columns?.title || 'Unknown',
      boardName: row.boards?.name || 'Unknown'
    }));

    const client = getOpenRouter();
    if (!client) {
      return res.json(localInsightsFallback(allTasks, productivityMetrics));
    }

    // If data is missing from frontend, calculate it from DB
    if (!tasksHistory || (Array.isArray(tasksHistory) && tasksHistory.length === 0)) {
      tasksHistory = allTasks.filter((t: any) => t.columnName.toLowerCase().includes('done')).slice(0, 50);
    }

    if (!productivityMetrics || Object.keys(productivityMetrics).length === 0) {
      const total = allTasks.length;
      const completed = allTasks.filter((t: any) => t.columnName.toLowerCase().includes('done')).length;
      const overdue = allTasks.filter((t: any) => t.dueDate && new Date(t.dueDate) < new Date() && !t.columnName.toLowerCase().includes('done')).length;
      
      productivityMetrics = {
        totalTasks: total,
        completedTasks: completed,
        overdueTasks: overdue,
        completionRate: total > 0 ? completed / total : 0
      };
    }

    if (!scheduleAdherence || Object.keys(scheduleAdherence).length === 0) {
      scheduleAdherence = {
        onTimeRate: 0.85, // estimate
        missedDeadlines: allTasks.filter((t: any) => t.dueDate && new Date(t.dueDate) < new Date() && !t.columnName.toLowerCase().includes('done')).length
      };
    }

    const prompt = `As an AI productivity analyst, generate detailed insights based on the user's REAL activity data.
    IMPORTANT: Provide specific, data-driven insights. Do not use generic advice.

User's current workspace state:
- Total Tasks: ${productivityMetrics.totalTasks}
- Completed: ${productivityMetrics.completedTasks}
- Overdue: ${productivityMetrics.overdueTasks}
- Completion Rate: ${Math.round(productivityMetrics.completionRate * 100)}%

Recent Task History (Samples): ${JSON.stringify(tasksHistory.slice(0, 10))}
Active Tasks (Samples): ${JSON.stringify(allTasks.filter((t: any) => !t.columnName.toLowerCase().includes('done')).slice(0, 10))}

Analyze the data and provide comprehensive insights covering:
- Weekly and monthly productivity trends
- Time tracking analysis based on task priorities
- Peak performance identification
- Areas for improvement
- Predictions for upcoming weeks
- Task completion patterns

Respond with a JSON object like:
{
  "weeklyInsights": {
    "productivityTrend": "improving/declining/stable",
    "bestPerformingDays": ["Tuesday", "Thursday"],
    "averageCompletionRate": 0.78,
    "timeWasted": 1.2
  },
  "monthlyOverview": {
    "completedTasks": 120,
    "missedDeadlines": 3,
    "efficiencyRating": 0.82,
    "improvementPercentage": 12
  },
  "timeTracking": {
    "totalScheduledHours": 40,
    "actualWorkedHours": 42,
    "focusTimePercentage": 0.65,
    "breakEffectiveness": 0.78
  },
  "predictions": {
    "nextWeekCapacity": 0.85,
    "deadlineRiskTasks": ["task_id_1", "task_id_3"],
    "estimatedCompletionRate": 0.80
  },
  "improvementSuggestions": [
    "Schedule deep work during Tuesday/Thursday mornings",
    "Reduce multitasking between creative and analytical tasks",
    "Take more frequent short breaks during afternoon hours"
  ]
}
Only respond with valid JSON, no markdown.`;

    const completion = await client.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: AI_MODEL,
      temperature: 0.5,
      max_tokens: 1200,
    });

    const responseText = completion.choices?.[0]?.message?.content || '';

    try {
      const data = await extractJsonFromResponse(responseText);
      res.json(data);
    } catch (parseError) {
      console.warn('Failed to parse response for insights analysis, returning smart local analysis');
      return res.json(localInsightsFallback(allTasks, productivityMetrics));
    }
  } catch (e) {
    console.warn('Insights analysis AI request failed, falling back to smart local analysis:', e);
    res.json(localInsightsFallback(allTasks, productivityMetrics));
  }
});

router.post('/pro/task-bundling', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!(await requireProTier(req, res))) return;

    const client = getOpenRouter();
    if (!client) {
      return res.status(503).json({
        error: 'AI service is currently unavailable. Please set up your OPENROUTER_API_KEY.'
      });
    }

    const { tasks: inputTasks, contextSwitchingGoals } = req.body;

    if (!inputTasks || !Array.isArray(inputTasks)) {
      return res.status(400).json({ error: 'Tasks array is required' });
    }

    // Get user's data for context
    const userDataResponse = await db.select()
      .from(tasks)
      .leftJoin(boards, eq(tasks.boardId, boards.id))
      .leftJoin(columns, eq(tasks.columnId, columns.id))
      .where(eq(boards.userId, req.userId!))
      .orderBy(desc(tasks.createdAt))
      .limit(200);

    const userData = {
      tasks: userDataResponse.map((row: any) => ({
        id: row.tasks.id,
        title: row.tasks.title,
        description: row.tasks.description || '',
        priority: row.tasks.priority,
        dueDate: row.tasks.dueDate || null,
        createdAt: row.tasks.createdAt,
        updatedAt: row.tasks.updatedAt,
        columnId: row.tasks.columnId,
        boardId: row.tasks.boardId,
        order: row.tasks.order,
        columnName: row.columns?.title || 'Unknown',
        boardName: row.boards?.name || 'Unknown'
      }))
    };

    const prompt = `As an AI task organizer, group similar tasks to minimize context switching and improve focus.

User's current tasks: ${JSON.stringify(userData.tasks.slice(0, 30))}  // Limit to first 30 tasks
Tasks: ${JSON.stringify(inputTasks)}
Context switching reduction goals: ${contextSwitchingGoals || 'Maximize focus time'}

Analyze the tasks and create bundles that group similar activities together based on:
- Task type/category
- Required mental mode (analytical, creative, administrative)
- Tools/resources needed
- Energy level required
- Priority levels

Respond with a JSON object like:
{
  "taskBundles": [
    {
      "bundleId": "morning-focus-block",
      "bundleName": "Deep Work Session",
      "tasks": ["task_id_1", "task_id_3"],
      "estimatedTime": 120,
      "optimalTimeOfDay": "morning",
      "mentalMode": "analytical",
      "energyLevel": "high"
    }
  ],
  "bundlingRationale": "Grouped analytical tasks to maintain concentration",
  "expectedBenefits": {
    "timeSaved": 25,
    "contextSwitchesReduced": 5,
    "focusScoreImprovement": 0.3
  }
}`;

    const completion = await client.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: AI_MODEL,
      temperature: 0.6,
      max_tokens: 800,
    });

    const responseText = completion.choices?.[0]?.message?.content || '';

    try {
      const data = await extractJsonFromResponse(responseText);
      res.json(data);
    } catch (parseError) {
      console.error('Failed to parse response for task bundling:', parseError);
      return res.status(500).json({ error: 'Failed to parse AI response. Please try again.' });
    }
  } catch (e) {
    console.error('Task bundling AI request failed:', e);
    res.status(500).json({ error: 'AI request failed. Please try again.' });
  }
});

router.post('/task-builder', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await getAuthenticatedUser(req, res);
    if (!user) return;

    const { input, columns: boardColumns, tags: availableTags, attachedFiles, attachedImages } = req.body;
    if (!input || typeof input !== 'string' || !input.trim()) {
      return res.status(400).json({ error: 'Input text is required' });
    }

    const client = getOpenRouter();
    if (!client) {
      return res.json(localAiTaskFallback(input, boardColumns, availableTags));
    }

    try {
      const safeInput = sanitize(input);
      const columnsContext = Array.isArray(boardColumns) && boardColumns.length > 0
        ? `Available groups: ${boardColumns.map((c: any) => c.title).join(', ')}.`
        : '';
      const tagsContext = Array.isArray(availableTags) && availableTags.length > 0
        ? `Available tags (choose from these exact names): ${availableTags.join(', ')}.`
        : '';

      const allAttachedNames = [
        ...(Array.isArray(attachedFiles) ? attachedFiles : []),
        ...(Array.isArray(attachedImages) ? attachedImages : []),
      ].map(n => String(n).trim()).filter(Boolean);

      const attachmentsContext = allAttachedNames.length > 0
        ? `Attached files and images available for reference: ${allAttachedNames.join(', ')}.`
        : '';

      const today = new Date().toISOString().split('T')[0];

      const prompt = `You are a task management AI. The user describes a task, project, or goal in plain text. Extract all relevant information and return a fully structured task JSON.

Today's date: ${today}
${columnsContext}
${tagsContext}
${attachmentsContext}

User input:
"""
${safeInput}
"""

Return ONLY a valid JSON object with these exact fields:
{
  "title": "concise task title",
  "description": "empty string unless the user provided a detailed description separate from title",
  "priority": "urgent|high|medium|low|none",
  "startDate": "YYYY-MM-DD or null",
  "startTime": "HH:MM or null",
  "dueDate": "YYYY-MM-DD or null",
  "dueTime": "HH:MM or null",
  "duration": 45,
  "group": "suggested group or null",
  "status": "to_do",
  "subtasks": [
    { "text": "subtask description", "durationMinutes": 15 }
  ],
  "checklistItems": ["step1", "step2"],
  "tags": ["tag1"]
}`;

      const responseText = await generateContentWithRetry(prompt, 2);
      const taskData = await extractJsonFromResponse(responseText);
      res.json(taskData);
    } catch (innerErr) {
      console.warn('task-builder AI call failed, using smart local generator:', innerErr);
      res.json(localAiTaskFallback(input, boardColumns, availableTags));
    }
  } catch (error) {
    console.error('AI task builder outer error:', error);
    res.json(localAiTaskFallback(req.body?.input || 'New Task', req.body?.columns, req.body?.tags));
  }
});

router.post('/premium/ai-prioritize', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await requireProTier(req, res);
    if (!user) return;

    const { tasks: inputTasks } = req.body;
    if (!Array.isArray(inputTasks)) {
      return res.status(400).json({ error: 'Tasks array is required' });
    }

    const prompt = `You are a professional productivity coach. Prioritize these tasks based on their importance, deadlines, and titles. Return the tasks in the optimal order of execution.
    
    Tasks: ${JSON.stringify(inputTasks.map(t => ({ id: t.id, title: t.title, dueDate: t.dueDate, priority: t.priority })))}
    
    Respond ONLY with a JSON array of task IDs in the prioritized order.
    Example: ["id1", "id2", "id3"]`;

    const responseText = await generateContentWithRetry(prompt);
    const prioritizedIds = await extractJsonFromResponse(responseText);

    if (Array.isArray(prioritizedIds)) {
      res.json(prioritizedIds);
    } else {
      throw new Error('Invalid response from AI');
    }
  } catch (error) {
    console.error('AI prioritization failed:', error);
    res.status(500).json({ error: 'AI prioritization failed' });
  }
});

// AI dashboard widgets - powers the AI Productivity Score, AI Task Prioritizer,
// AI Bottleneck Detector and AI Weekly Summary widgets on the dashboard.
// Analysis is available on all tiers; the AI widgets themselves remain Pro-gated client-side.
router.post('/pro/dashboard-widgets', requireAuth, async (req: AuthRequest, res: Response) => {
  const { tasks } = req.body;
  let storedLanguage = 'en';
  try {
    const [settings] = await db
      .select({ language: userSettings.language })
      .from(userSettings)
      .where(eq(userSettings.userId, req.userId!))
      .limit(1);
    if (settings?.language) storedLanguage = settings.language;
  } catch {
    // Fallback cleanly if settings row cannot be read
  }
  const langCode = normalizeLanguageCode(req.body?.language || storedLanguage || 'en');
  const targetLang = languageDisplayLabel(langCode);

  const safeTasks: any[] = (Array.isArray(tasks) ? tasks : []).slice(0, 120).map((t: any) => ({
    id: String(t?.id ?? ''),
    title: String(t?.title ?? '').slice(0, 120),
    priority: t?.priority || 'none',
    status: t?.status || 'to_do',
    completed: Boolean(t?.completed),
    dueDate: t?.dueDate || null,
    dueTime: t?.dueTime || null,
    duration: Math.max(0, Number(t?.duration) || 0),
    projectName: t?.projectName ? String(t.projectName).slice(0, 60) : null,
    createdAt: t?.createdAt || null,
    completedAt: t?.completedAt || null,
    updatedAt: t?.updatedAt || null,
  }));

  const validIds = new Set(safeTasks.map((t: any) => t.id).filter(Boolean));
  const isDone = (t: any) => t.completed || /done|completed|finish/i.test(String(t.status || ''));
  const active = safeTasks.filter((t: any) => !isDone(t));
  const completed = safeTasks.filter((t: any) => isDone(t));
  const overdue = active.filter((t: any) => {
    if (!t.dueDate) return false;
    const due = t.dueTime ? new Date(`${t.dueDate}T${t.dueTime}`) : new Date(`${t.dueDate}T23:59:59`);
    return !Number.isNaN(due.getTime()) && due.getTime() < Date.now();
  });
  const todayStr = new Date().toISOString().slice(0, 10);

  const fallback = localDashboardWidgetsFallback(safeTasks, active, completed, overdue, langCode);

  if (safeTasks.length === 0) {
    return res.json({
      productivityScore: {
        score: 0,
        summary: translateAnalytics(
          langCode,
          'No tasks logged yet. Add your first task with a priority and due date so AI can calculate your productivity score, surface bottlenecks, and build an execution plan.'
        ),
        focusAreas: [],
        contributors: [],
        penalties: [],
      },
      nextTasks: [],
      bottlenecks: [],
      weeklySummary: translateAnalytics(
        langCode,
        'No task activity recorded yet. Complete or schedule a few tasks to generate a data-backed weekly recap.'
      ),
    });
  }

  const client = getOpenRouter();
  if (!client) {
    return res.json(fallback);
  }

  try {
    const prompt = `You are an AI productivity analyst powering live dashboard widgets. Today's date is ${todayStr}.
TARGET OUTPUT LANGUAGE: ${targetLang} (code: ${langCode}).
CRITICAL REQUIREMENT: Write EVERY single natural-language string in your JSON response natively in ${targetLang}. Never leave English prose when target language is not English. Keep task IDs untouched.

Analyze ONLY the user's real data below and produce detailed, specific, multi-sentence, data-grounded output. NEVER write vague 1-sentence platitudes; reference real counts, task titles, priorities, deadlines, and concrete next steps. Never invent tasks, projects, or numbers that are not present in the data.

WORKSPACE SNAPSHOT:
- Total tasks: ${safeTasks.length}
- Active: ${active.length}
- Completed: ${completed.length}
- Overdue: ${overdue.length}
- Completion rate: ${safeTasks.length > 0 ? Math.round((completed.length / safeTasks.length) * 100) : 0}%

Overdue task titles: ${overdue.slice(0, 8).map((t: any) => t.title).join(' | ') || 'none'}

ACTIVE TASKS (${active.length}):
${active.slice(0, 60).map((t: any) => `- ${t.id} | "${t.title}" | priority=${t.priority} | due=${t.dueDate || 'none'}${t.dueTime ? ' ' + t.dueTime : ''} | est=${t.duration}min | project=${t.projectName || 'none'}`).join('\n') || '(none)'}

COMPLETED TASKS (recent, ${completed.length}):
${completed.slice(0, 20).map((t: any) => `- ${t.id} | "${t.title}" | completedAt=${t.completedAt || 'unknown'}`).join('\n') || '(none)'}

Respond with ONLY valid JSON shaped exactly like:
{
  "productivityScore": {
    "score": 0-100 integer,
    "summary": "a rich 3-4 sentence analytical evaluation in ${targetLang} with exact task counts, completion %, and schedule risk",
    "focusAreas": ["3-5 concrete strategic focus actions in ${targetLang}"],
    "contributors": ["2-3 specific positive drivers backed by numbers/task titles in ${targetLang}"],
    "penalties": ["1-3 specific schedule drags/penalties backed by numbers/task titles in ${targetLang}"]
  },
  "nextTasks": [
    { "id": "task id from ACTIVE TASKS", "reason": "detailed 2-3 sentence explanation in ${targetLang} explaining urgency, impact, and how to tackle it" }
  ],
  "bottlenecks": [
    { "id": "task id from data", "reason": "detailed diagnostic in ${targetLang} of why it stalled", "suggestion": "concrete multi-step recipe in ${targetLang} to unblock it" }
  ],
  "weeklySummary": "executive-level natural language recap in ${targetLang} (4-6 sentences covering throughput, risk, project concentration, and next-week focus)"
}`;

    let responseText = await generateContentWithRetry(prompt);
    let parsed: any;
    try {
      parsed = await extractJsonFromResponse(responseText);
    } catch {
      try {
        responseText = await generateContentWithRetry(prompt, 1, true, true);
        parsed = await extractJsonFromResponse(responseText);
      } catch {
        parsed = null;
      }
    }

    if (!parsed || !parsed.productivityScore) {
      console.warn('Dashboard widgets: AI output unparseable, returning smart local fallback.');
      return res.json(fallback);
    }

    const clampInt = (v: any, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
    const scoreObj = parsed.productivityScore && typeof parsed.productivityScore === 'object' ? parsed.productivityScore : {};
    const focusAreas = (Array.isArray(scoreObj.focusAreas) ? scoreObj.focusAreas : [])
      .map((f: any) => String(f ?? '').slice(0, 160))
      .filter(Boolean)
      .slice(0, 4);
    const contributors = (Array.isArray(scoreObj.contributors) ? scoreObj.contributors : [])
      .map((f: any) => String(f ?? '').slice(0, 220))
      .filter(Boolean)
      .slice(0, 4);
    const penalties = (Array.isArray(scoreObj.penalties) ? scoreObj.penalties : [])
      .map((f: any) => String(f ?? '').slice(0, 220))
      .filter(Boolean)
      .slice(0, 4);
    const nextTasks = (Array.isArray(parsed?.nextTasks) ? parsed.nextTasks : [])
      .map((t: any) => ({ id: String(t?.id ?? ''), reason: String(t?.reason ?? '').slice(0, 420) }))
      .filter((t: any) => t.id && validIds.has(t.id))
      .slice(0, 6);
    const bottlenecks = (Array.isArray(parsed?.bottlenecks) ? parsed.bottlenecks : [])
      .map((t: any) => ({ id: String(t?.id ?? ''), reason: String(t?.reason ?? '').slice(0, 420), suggestion: String(t?.suggestion ?? '').slice(0, 420) }))
      .filter((t: any) => t.id && validIds.has(t.id))
      .slice(0, 5);

    res.json({
      productivityScore: {
        score: clampInt(scoreObj.score, 0, 100),
        summary: String(scoreObj.summary ?? '').slice(0, 650) || fallback.productivityScore.summary,
        focusAreas: focusAreas.length > 0 ? focusAreas : fallback.productivityScore.focusAreas,
        contributors: contributors.length > 0 ? contributors : fallback.productivityScore.contributors,
        penalties: penalties.length > 0 ? penalties : fallback.productivityScore.penalties,
      },
      nextTasks: nextTasks.length > 0 ? nextTasks : fallback.nextTasks,
      bottlenecks: bottlenecks.length > 0 ? bottlenecks : fallback.bottlenecks,
      weeklySummary: String(parsed?.weeklySummary ?? '').slice(0, 1200) || fallback.weeklySummary,
    });
  } catch (e) {
    console.warn('Dashboard widgets AI request failed, falling back gracefully to local:', e);
    res.json(fallback);
  }
});

export default router;
