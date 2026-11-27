import { Router, Response } from 'express';
import crypto from 'crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { db, pool } from '../db.js';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import { getSettingNumber } from '../lib/settings.js';
import { resolveEffectiveUserPlan } from '../lib/orgLifecycle.js';
import {
  boardSnapshots,
  noteSnapshots,
  projectJoinRequests,
  projectMembers,
  projects,
  projectMemberNotes,
  users,
  userNotifications,
} from '../../shared/schema.js';

const router = Router();

// --- Project chat uploads -------------------------------------------------
const CHAT_MIMES = [
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml',
  'application/pdf', 'text/plain', 'text/csv', 'text/markdown', 'text/x-markdown',
  'application/zip', 'application/x-zip-compressed',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/octet-stream',
];
const CHAT_EXT = /\.(jpe?g|png|gif|webp|svg|pdf|txt|csv|md|zip|docx?|odt|xlsx?)$/i;

// memoryStorage: bytes go into project_chat_messages.attachment_data. uploads/
// is ephemeral on Render/Vercel, so a disk-only copy shows a broken image after
// a restart. multer needs a static cap; the real limit is enforced per request
// from the max_attachment_mb setting.
const uploadChatFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (CHAT_MIMES.includes(file.mimetype) || CHAT_EXT.test(file.originalname)) cb(null, true);
    else cb(new Error('File type not allowed'));
  },
});

function sanitizeChatFilename(name: string): string {
  return String(name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
}

const handleChatUpload = (req: any, res: Response, next: any) => {
  const contentType = String(req.headers['content-type'] || '');
  if (!contentType.includes('multipart/form-data')) return next();
  uploadChatFile.single('file')(req, res, (err: any) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Invalid file upload' });
    }
    next();
  });
};

async function hasProjectChatAccess(projectId: number, userId: number): Promise<boolean> {
  if (!Number.isFinite(projectId) || projectId <= 0) return false;
  const membership = await db
    .select()
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
  if (membership.length > 0) return true;
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  return Boolean(project && project.ownerId === userId);
}

const INLINE_MIME_PREFIXES = ['image/', 'application/pdf', 'text/'];

const PLAN_LIMITS: Record<'free' | 'premium' | 'pro', number> = {
  free: 5,
  premium: 15,
  pro: 20,
};

const PROJECT_MEMBER_LIMITS: Record<'free' | 'premium' | 'pro', number> = {
  free: 10,
  premium: 15,
  pro: 20,
};

const PROJECT_COLUMN_LIMITS: Record<'free' | 'premium' | 'pro', number> = {
  free: 10,
  premium: 15,
  pro: 20,
};

type ProjectRole = 'owner' | 'member' | 'view' | 'edit' | 'full edit' | 'admin';

function getPlanTier(tier?: string | null): 'free' | 'premium' | 'pro' {
  if (tier === 'pro') return 'pro';
  if (tier === 'premium') return 'premium';
  return 'free';
}

async function getProjectMembershipCount(userId: number) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(projectMembers)
    .where(eq(projectMembers.userId, userId));
  return row?.count ?? 0;
}

/** Create an in-app invite notification once per pending join request. */
async function notifyProjectInvite(params: {
  userId: number;
  requestId: number;
  projectId: number;
  projectName: string;
  ownerName: string;
  inviteCode?: string;
}) {
  const { userId, requestId, projectId, projectName, ownerName, inviteCode } = params;
  const existing = await db
    .select()
    .from(userNotifications)
    .where(and(eq(userNotifications.userId, userId), eq(userNotifications.type, 'project_invite')))
    .limit(50);
  const existingNotif = existing.find(n => {
    try { return JSON.parse((n as any).data || '{}').requestId === requestId; } catch { return false; }
  });
  if (existingNotif) {
    await db.update(userNotifications).set({
      read: false,
      title: 'Project invitation',
      message: `${ownerName} invited you to join "${projectName}".`,
      data: JSON.stringify({
        requestId,
        projectId,
        projectName,
        ownerName,
        inviteCode,
        inviteLink: inviteCode ? `/projects?join=${inviteCode}` : undefined,
      }),
      createdAt: new Date().toISOString(),
    } as any).where(eq(userNotifications.id, (existingNotif as any).id));
    return;
  }
  await db.insert(userNotifications).values({
    userId,
    type: 'project_invite',
    title: 'Project invitation',
    message: `${ownerName} invited you to join "${projectName}".`,
    data: JSON.stringify({
      requestId,
      projectId,
      projectName,
      ownerName,
      inviteCode,
      inviteLink: inviteCode ? `/projects?join=${inviteCode}` : undefined,
    }),
    read: false,
  } as any);
}

/** Remove the actionable invite notification once the request is resolved. */
async function clearInviteNotification(userId: number, requestId: number) {
  try {
    const rows = await db
      .select()
      .from(userNotifications)
      .where(and(eq(userNotifications.userId, userId), eq(userNotifications.type, 'project_invite')));
    const ids = rows
      .filter(n => {
        try { return JSON.parse((n as any).data || '{}').requestId === requestId; } catch { return false; }
      })
      .map(n => (n as any).id);
    for (const id of ids) {
      await db.delete(userNotifications).where(eq(userNotifications.id, id));
    }
  } catch (error) {
    console.error('Failed to clear invite notification:', error);
  }
}

function formatProjectMember(member: { id: number; name: string | null; email: string; role: string }) {
  return {
    id: member.id,
    name: member.name || member.email.split('@')[0],
    email: member.email,
    role: member.role as ProjectRole,
  };
}

async function serializeProject(projectId: number) {
  const project = await db.select().from(projects).where(eq(projects.id, projectId));
  if (project.length === 0) return null;

  const members = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: projectMembers.role,
    })
    .from(projectMembers)
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(eq(projectMembers.projectId, projectId));

  const normalized = members.map(formatProjectMember);
  if (!normalized.some(m => m.id === project[0].ownerId)) {
    const [owner] = await db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, project[0].ownerId));
    if (owner) {
      normalized.unshift(formatProjectMember({ ...owner, role: 'owner' }));
    }
  }

  return {
    ...project[0],
    members: normalized,
    memberCount: normalized.length,
  };
}

router.get('/', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const [memberships, ownedProjects] = await Promise.all([
      db.select({ projectId: projectMembers.projectId })
        .from(projectMembers)
        .where(eq(projectMembers.userId, req.userId!)),
      db.select({ id: projects.id })
        .from(projects)
        .where(eq(projects.ownerId, req.userId!)),
    ]);

    const projectIds = [...new Set([
      ...memberships.map(m => m.projectId),
      ...ownedProjects.map(p => p.id),
    ])];
    if (projectIds.length === 0) return res.json({ projects: [] });

    const [projectRows, memberRows] = await Promise.all([
      db.select().from(projects).where(inArray(projects.id, projectIds)),
      db.select({
        projectId: projectMembers.projectId,
        id: users.id,
        name: users.name,
        email: users.email,
        role: projectMembers.role,
      })
        .from(projectMembers)
        .innerJoin(users, eq(users.id, projectMembers.userId))
        .where(inArray(projectMembers.projectId, projectIds)),
    ]);

    const membersByProject = new Map<number, typeof memberRows>();
    memberRows.forEach(m => {
      const list = membersByProject.get(m.projectId) || [];
      list.push(m);
      membersByProject.set(m.projectId, list);
    });

    const missingOwnerIds = [...new Set(
      projectRows
        .filter(p => !(membersByProject.get(p.id) || []).some(m => m.id === p.ownerId))
        .map(p => p.ownerId),
    )];
    const ownerMap = new Map<number, { id: number; name: string | null; email: string }>();
    if (missingOwnerIds.length > 0) {
      const owners = await db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(inArray(users.id, missingOwnerIds));
      owners.forEach(o => ownerMap.set(o.id, o));
    }

    const projectById = new Map(projectRows.map(p => [p.id, p]));
    const serialised = projectIds
      .map(id => projectById.get(id))
      .filter((p): p is typeof projectRows[number] => !!p)
      .map(p => {
        const members = (membersByProject.get(p.id) || []).map(formatProjectMember);
        if (!members.some(m => m.id === p.ownerId)) {
          const owner = ownerMap.get(p.ownerId);
          if (owner) {
            members.unshift(formatProjectMember({ ...owner, role: 'owner' }));
          }
        }
        return {
          ...p,
          members,
          memberCount: members.length,
        };
      });
    res.json({ projects: serialised });
  } catch (error) {
    console.error('Get projects error:', error);
    res.status(500).json({ error: 'Failed to get projects' });
  }
});

router.post('/', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { name, description, color } = req.body;
    if (!name || String(name).trim().length < 2) {
      return res.status(400).json({ error: 'Project name must be at least 2 characters' });
    }

    const effectivePlan = await resolveEffectiveUserPlan(req.userId!);
    const planTier = effectivePlan.tier;
    const projectCount = await getProjectMembershipCount(req.userId!);

    if (projectCount >= PLAN_LIMITS[planTier]) {
      return res.status(402).json({
        error: 'PLAN_LIMIT_REACHED',
        message: `You have reached your ${planTier} plan limit of ${PLAN_LIMITS[planTier]} projects.`,
        limit: PLAN_LIMITS[planTier],
        current: projectCount,
      });
    }

    const inviteCode = crypto.randomBytes(16).toString('hex');
    const [created] = await db.insert(projects).values({
      name: String(name).trim(),
      description: String(description || '').trim(),
      color: String(color || '#3b82f6'),
      ownerId: req.userId!,
      inviteCode,
    }).returning();

    await db.insert(projectMembers).values({
      projectId: created.id,
      userId: req.userId!,
      role: 'owner',
    });

    const project = await serializeProject(created.id);
    res.json({ project });
  } catch (error) {
    console.error('Create project error:', error);
    res.status(500).json({ error: 'Failed to create project' });
  }
});

router.patch('/:projectId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const membership = await db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, req.userId!)));

    if (membership.length === 0) {
      return res.status(403).json({ error: 'Not a member of this project' });
    }

    const updates: any = {};
    for (const key of ['name', 'description', 'color', 'archived', 'completed'] as const) {
      if (key in req.body) updates[key] = req.body[key];
    }

    if (typeof updates.name === 'string' && updates.name.trim().length < 2) {
      return res.status(400).json({ error: 'Project name must be at least 2 characters' });
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'No updates provided' });
    }

    await db.update(projects)
      .set({ ...updates, updatedAt: new Date().toISOString() })
      .where(eq(projects.id, projectId));

    const project = await serializeProject(projectId);
    res.json({ project });
  } catch (error) {
    console.error('Update project error:', error);
    res.status(500).json({ error: 'Failed to update project' });
  }
});

router.delete('/:projectId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const project = await db.select().from(projects).where(eq(projects.id, projectId));
    if (project.length === 0) {
      return res.status(404).json({ error: 'Project not found' });
    }

    if (project[0].ownerId !== req.userId!) {
      return res.status(403).json({ error: 'Only the owner can delete this project' });
    }

    // Several tables reference projects.id WITHOUT ON DELETE CASCADE (members,
    // member notes, milestones, notes/goals/habits.project_id …), and the live
    // DB's constraints depend on which migration/init path created it, so a bare
    // DELETE failed with an FK violation. Discover every FK pointing at
    // projects(id) and clear it inside one transaction: optional links are
    // nulled (the user's notes/goals/habits survive), required ones deleted.
    // ?items=delete also removes the project's notes; the default ("move")
    // keeps them as personal notes (project_id nulled below). Tasks live in
    // each user's board snapshot and are moved/deleted by the client.
    const deleteItems = String(req.query.items || '') === 'delete';
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // pg_catalog, not information_schema: constraint_column_usage only lists
      // tables owned by the current role, which made the FK list come back
      // empty (and the DELETE fail) on hosted databases.
      const fkResult = await client.query(
        `SELECT n.nspname AS table_schema, c.relname AS table_name, a.attname AS column_name,
                CASE WHEN a.attnotnull THEN 'NO' ELSE 'YES' END AS is_nullable
           FROM pg_constraint con
           JOIN pg_class c ON c.oid = con.conrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
          WHERE con.contype = 'f'
            AND con.confrelid = 'projects'::regclass
            AND con.conrelid <> 'projects'::regclass`,
      );
      if (deleteItems) {
        const notesTable = await client.query(`SELECT to_regclass('notes') AS t`);
        if (notesTable.rows[0]?.t) {
          // Savepoint: if another table still references these notes, keep
          // them (unlinked below) rather than failing the whole delete.
          await client.query('SAVEPOINT del_notes');
          try {
            await client.query('DELETE FROM notes WHERE project_id = $1', [projectId]);
            await client.query('RELEASE SAVEPOINT del_notes');
          } catch (notesErr) {
            console.warn('Delete project: could not delete notes, unlinking instead:', notesErr);
            await client.query('ROLLBACK TO SAVEPOINT del_notes');
          }
        }
      }
      const qi = (s: string) => '"' + String(s).replace(/"/g, '""') + '"';
      const seen = new Set<string>();
      for (const row of fkResult.rows as Array<{ table_schema: string; table_name: string; column_name: string; is_nullable: string }>) {
        const key = `${row.table_schema}.${row.table_name}.${row.column_name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const target = `${qi(row.table_schema)}.${qi(row.table_name)}`;
        if (row.is_nullable === 'YES') {
          await client.query(`UPDATE ${target} SET ${qi(row.column_name)} = NULL WHERE ${qi(row.column_name)} = $1`, [projectId]);
        } else {
          await client.query(`DELETE FROM ${target} WHERE ${qi(row.column_name)} = $1`, [projectId]);
        }
      }
      await client.query('DELETE FROM projects WHERE id = $1', [projectId]);
      await client.query('COMMIT');
    } catch (txError) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw txError;
    } finally {
      client.release();
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete project error:', error);
    res.status(500).json({ error: 'Failed to delete project' });
  }
});

router.post('/:projectId/invite', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required' });

    const project = await db.select().from(projects).where(eq(projects.id, projectId));
    if (project.length === 0) return res.status(404).json({ error: 'Project not found' });

    const membership = await db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, req.userId!)));
    if (membership.length === 0) return res.status(403).json({ error: 'Not a member of this project' });

    const ownerTier = project[0]?.ownerId ? (await resolveEffectiveUserPlan(project[0].ownerId)).tier : 'free';
    const [memberCountRow] = await db.select({ count: sql<number>`count(*)::int` }).from(projectMembers).where(eq(projectMembers.projectId, projectId));
    const currentMemberCount = memberCountRow?.count ?? 0;
    if (currentMemberCount >= PROJECT_MEMBER_LIMITS[ownerTier]) {
      return res.status(403).json({
        error: 'PROJECT_MEMBER_LIMIT_REACHED',
        message: `This project has reached the limit of ${PROJECT_MEMBER_LIMITS[ownerTier]} members for the ${ownerTier} plan.`,
        limit: PROJECT_MEMBER_LIMITS[ownerTier],
      });
    }

    const targetUser = await db.select().from(users).where(eq(users.email, String(email).trim().toLowerCase()));
    if (targetUser.length === 0) {
      return res.status(202).json({
        message: 'Invite link generated. The user can join after creating an account.',
        inviteCode: project[0].inviteCode,
      });
    }

    const recipient = targetUser[0];
    const recipientProjectCount = await getProjectMembershipCount(recipient.id);
    const recipientPlanTier = (await resolveEffectiveUserPlan(recipient.id)).tier;
    const recipientLimit = PLAN_LIMITS[recipientPlanTier];

    if (recipientProjectCount >= recipientLimit) {
      return res.status(402).json({
        error: 'RECIPIENT_LIMIT_REACHED',
        message: 'This user cannot join any more projects on their current plan.',
        limit: recipientLimit,
      });
    }

    const existing = await db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, recipient.id)));
    if (existing.length > 0) {
      return res.status(400).json({ error: 'User is already a member of this project' });
    }

    // Invites sent by the owner/member are pre-approved invitations for the recipient
    const existingRequest = await db
      .select()
      .from(projectJoinRequests)
      .where(and(eq(projectJoinRequests.projectId, projectId), eq(projectJoinRequests.userId, recipient.id)));

    const ownerRow = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, project[0].ownerId))
      .limit(1);
    const ownerName = ownerRow[0]?.name || 'The project owner';

    // Ensure project has an inviteCode
    let inviteCode = project[0].inviteCode;
    if (!inviteCode) {
      inviteCode = crypto.randomBytes(16).toString('hex');
      await db.update(projects).set({ inviteCode }).where(eq(projects.id, projectId));
    }

    let requestId: number | null = null;
    if (existingRequest.length > 0) {
      await db.update(projectJoinRequests)
        .set({ status: 'invited', updatedAt: new Date().toISOString() })
        .where(and(eq(projectJoinRequests.projectId, projectId), eq(projectJoinRequests.userId, recipient.id)));
      requestId = existingRequest[0].id;
    } else {
      const [createdRequest] = await db.insert(projectJoinRequests).values({
        projectId,
        userId: recipient.id,
        status: 'invited',
      }).returning();
      requestId = createdRequest?.id ?? null;
    }

    if (requestId) {
      try {
        await notifyProjectInvite({
          userId: recipient.id,
          requestId,
          projectId,
          projectName: project[0].name,
          ownerName,
          inviteCode,
        });
      } catch (notifyError) {
        console.error('Failed to create invite notification:', notifyError);
      }
    }

    res.json({
      pending: false,
      invited: true,
      inviteCode,
      message: 'Invitation sent! The user has received an invite link in their notification panel.',
    });
  } catch (error) {
    console.error('Invite project member error:', error);
    res.status(500).json({ error: 'Failed to invite member' });
  }
});

router.post('/join/:inviteCode', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { inviteCode } = req.params;
    const project = await db.select().from(projects).where(eq(projects.inviteCode, inviteCode));
    if (project.length === 0) return res.status(404).json({ error: 'Project not found' });

    const projectId = project[0].id;
    const existing = await db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, req.userId!)));
    if (existing.length > 0) {
      return res.json({ project: await serializeProject(projectId) });
    }

    const planTier = (await resolveEffectiveUserPlan(req.userId!)).tier;
    const currentCount = await getProjectMembershipCount(req.userId!);
    if (currentCount >= PLAN_LIMITS[planTier]) {
      return res.status(402).json({
        error: 'PLAN_LIMIT_REACHED',
        message: 'You cannot join any more projects on your current plan.',
      });
    }

    // Check if the user was already invited — accepting the invite link joins directly
    const existingRequest = await db
      .select()
      .from(projectJoinRequests)
      .where(and(eq(projectJoinRequests.projectId, projectId), eq(projectJoinRequests.userId, req.userId!)));

    if (existingRequest.length > 0 && existingRequest[0].status === 'invited') {
      const ownerTier = project[0]?.ownerId ? (await resolveEffectiveUserPlan(project[0].ownerId)).tier : 'free';
      const [memberCountRow] = await db.select({ count: sql<number>`count(*)::int` }).from(projectMembers).where(eq(projectMembers.projectId, projectId));
      const currentMemberCount = memberCountRow?.count ?? 0;
      if (currentMemberCount >= PROJECT_MEMBER_LIMITS[ownerTier]) {
        return res.status(403).json({
          error: 'PROJECT_MEMBER_LIMIT_REACHED',
          message: `This project has reached the limit of ${PROJECT_MEMBER_LIMITS[ownerTier]} members for the ${ownerTier} plan.`,
          limit: PROJECT_MEMBER_LIMITS[ownerTier],
        });
      }

      await db.insert(projectMembers).values({
        projectId,
        userId: req.userId!,
        role: 'member',
      });
      await db.update(projectJoinRequests)
        .set({ status: 'approved', updatedAt: new Date().toISOString() })
        .where(eq(projectJoinRequests.id, existingRequest[0].id));
      await clearInviteNotification(req.userId!, existingRequest[0].id);

      return res.json({
        pending: false,
        project: await serializeProject(projectId),
        message: 'Invitation accepted — joined project!',
      });
    }

    // Joining via public link creates a request — the owner approves before you join.
    if (existingRequest.length > 0 && existingRequest[0].status === 'pending') {
      return res.json({
        pending: true,
        project: { id: projectId, name: project[0].name },
        message: 'Your join request is already waiting for approval.',
      });
    }
    if (existingRequest.length > 0) {
      await db.update(projectJoinRequests)
        .set({ status: 'pending', updatedAt: new Date().toISOString() })
        .where(and(eq(projectJoinRequests.projectId, projectId), eq(projectJoinRequests.userId, req.userId!)));
    } else {
      await db.insert(projectJoinRequests).values({
        projectId,
        userId: req.userId!,
        status: 'pending',
      });
    }

    // Notify project owner so incoming join requests appear in their notification panel
    try {
      if (project[0].ownerId && project[0].ownerId !== req.userId!) {
        const [requesterRow] = await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, req.userId!)).limit(1);
        const requesterName = requesterRow?.name || requesterRow?.email || 'Someone';
        await db.insert(userNotifications).values({
          userId: project[0].ownerId,
          type: 'project_join_request',
          title: `Join request for ${project[0].name}`,
          message: `${requesterName} requested to join "${project[0].name}".`,
          data: JSON.stringify({ projectId, projectName: project[0].name, requesterId: req.userId! }),
          read: false,
        });
      }
    } catch { /* non-fatal notification failure */ }

    res.json({
      pending: true,
      project: { id: projectId, name: project[0].name },
      message: 'Join request sent — the project owner will review it.',
    });
  } catch (error) {
    console.error('Join project error:', error);
    res.status(500).json({ error: 'Failed to join project' });
  }
});

// List pending join requests (owner only)
router.get('/:projectId/join-requests', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);

    const project = await db.select().from(projects).where(eq(projects.id, projectId));
    if (project.length === 0) return res.status(404).json({ error: 'Project not found' });
    if (project[0].ownerId !== req.userId!) {
      return res.status(403).json({ error: 'Only the owner can review join requests' });
    }

    const rows = await db
      .select({
        id: projectJoinRequests.id,
        userId: users.id,
        name: users.name,
        email: users.email,
        status: projectJoinRequests.status,
        createdAt: projectJoinRequests.createdAt,
      })
      .from(projectJoinRequests)
      .innerJoin(users, eq(users.id, projectJoinRequests.userId))
      .where(and(eq(projectJoinRequests.projectId, projectId), eq(projectJoinRequests.status, 'pending')));

    res.json({
      requests: rows.map(r => ({
        id: r.id,
        userId: r.userId,
        name: r.name || r.email.split('@')[0],
        email: r.email,
        createdAt: r.createdAt,
      })),
    });
  } catch (error) {
    console.error('List join requests error:', error);
    res.status(500).json({ error: 'Failed to load join requests' });
  }
});

// Approve a join request (owner only) — the user becomes a member.
router.post('/:projectId/join-requests/:requestId/approve', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const requestId = parseInt(req.params.requestId, 10);

    const project = await db.select().from(projects).where(eq(projects.id, projectId));
    if (project.length === 0) return res.status(404).json({ error: 'Project not found' });
    if (project[0].ownerId !== req.userId!) {
      return res.status(403).json({ error: 'Only the owner can approve join requests' });
    }

    const rows = await db
      .select()
      .from(projectJoinRequests)
      .where(and(eq(projectJoinRequests.id, requestId), eq(projectJoinRequests.projectId, projectId)));
    if (rows.length === 0 || rows[0].status !== 'pending') {
      return res.status(404).json({ error: 'Join request not found' });
    }

    const requesterId = rows[0].userId;
    const alreadyMember = await db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, requesterId)));
    if (alreadyMember.length === 0) {
      const planTier = (await resolveEffectiveUserPlan(requesterId)).tier;
      const currentCount = await getProjectMembershipCount(requesterId);
      if (currentCount >= PLAN_LIMITS[planTier]) {
        return res.status(402).json({
          error: 'RECIPIENT_LIMIT_REACHED',
          message: 'This user cannot join any more projects on their current plan.',
        });
      }
      await db.insert(projectMembers).values({
        projectId,
        userId: requesterId,
        role: 'edit',
      });
    }

    await db.update(projectJoinRequests)
      .set({ status: 'approved', updatedAt: new Date().toISOString() })
      .where(eq(projectJoinRequests.id, requestId));

    await clearInviteNotification(requesterId, requestId);

    res.json({ project: await serializeProject(projectId), message: 'Join request approved' });
  } catch (error) {
    console.error('Approve join request error:', error);
    res.status(500).json({ error: 'Failed to approve join request' });
  }
});

// Deny a join request (owner only) — the user does not become a member.
router.post('/:projectId/join-requests/:requestId/deny', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const requestId = parseInt(req.params.requestId, 10);

    const project = await db.select().from(projects).where(eq(projects.id, projectId));
    if (project.length === 0) return res.status(404).json({ error: 'Project not found' });
    if (project[0].ownerId !== req.userId!) {
      return res.status(403).json({ error: 'Only the owner can deny join requests' });
    }

    const rows = await db
      .select()
      .from(projectJoinRequests)
      .where(and(eq(projectJoinRequests.id, requestId), eq(projectJoinRequests.projectId, projectId)));
    if (rows.length === 0 || rows[0].status !== 'pending') {
      return res.status(404).json({ error: 'Join request not found' });
    }

    await db.update(projectJoinRequests)
      .set({ status: 'denied', updatedAt: new Date().toISOString() })
      .where(eq(projectJoinRequests.id, requestId));

    await clearInviteNotification(rows[0].userId, requestId);

    res.json({ ok: true, message: 'Join request denied' });
  } catch (error) {
    console.error('Deny join request error:', error);
    res.status(500).json({ error: 'Failed to deny join request' });
  }
});

// Update member role (owner only)
router.patch('/:projectId/members/:memberId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const memberId = parseInt(req.params.memberId, 10);
    const { role } = req.body;

    const project = await db.select().from(projects).where(eq(projects.id, projectId));
    if (project.length === 0) return res.status(404).json({ error: 'Project not found' });
    if (project[0].ownerId !== req.userId!) {
      return res.status(403).json({ error: 'Only the owner can update member roles' });
    }

    await db.update(projectMembers)
      .set({ role, updatedAt: new Date().toISOString() })
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, memberId)));

    const projectData = await serializeProject(projectId);
    res.json({ project: projectData, message: 'Member role updated' });
  } catch (error) {
    console.error('Update member role error:', error);
    res.status(500).json({ error: 'Failed to update member role' });
  }
});

// Remove member (owner only)
async function stripMemberAssignmentsFromSnapshots(projectId: number, removedUserId: number) {
  try {
    const memberRows = await db
      .select({ userId: projectMembers.userId })
      .from(projectMembers)
      .where(eq(projectMembers.projectId, projectId));
    const userIds = Array.from(new Set([...memberRows.map(m => m.userId), removedUserId]));
    if (userIds.length === 0) return;

    const cleanItems = (list: any[]) => {
      let touched = false;
      const next = list.map((item: any) => {
        if (!item || Number(item.projectId) !== projectId) return item;
        const usersList = Array.isArray(item.assignedToUsers) ? item.assignedToUsers : [];
        const idList = Array.isArray(item.assignedToUserIds) ? item.assignedToUserIds : [];
        const hasMember = item.assignedToUserId === removedUserId || idList.includes(removedUserId) || usersList.some((u: any) => u?.id === removedUserId);
        if (!hasMember) return item;
        touched = true;
        const nextUsers = usersList.filter((u: any) => u?.id !== removedUserId);
        const nextIds = idList.filter((id: number) => id !== removedUserId);
        const primary = nextUsers[0] ?? null;
        return {
          ...item,
          assignedToUsers: nextUsers,
          assignedToUserIds: nextIds,
          assignedToUserId: primary ? primary.id : null,
          assignedToUserName: primary ? primary.name : null,
        };
      });
      return { next, touched };
    };

    const scrubRow = async (snap: { id: number; snapshot: string }, table: typeof boardSnapshots | typeof noteSnapshots) => {
      try {
        const parsed = JSON.parse(snap.snapshot);
        if (!Array.isArray(parsed?.tasks)) return;
        const { next, touched } = cleanItems(parsed.tasks);
        if (!touched) return;
        await db.update(table)
          .set({ snapshot: JSON.stringify({ ...parsed, tasks: next }), updatedAt: new Date().toISOString() })
          .where(eq(table.id, snap.id));
      } catch { /* ignore invalid snapshot */ }
    };

    const existingBoards = await db.select().from(boardSnapshots).where(inArray(boardSnapshots.userId, userIds));
    for (const snap of existingBoards) {
      await scrubRow(snap, boardSnapshots);
    }

    for (const uid of userIds) {
      const latestNotes = await db.select().from(noteSnapshots).where(eq(noteSnapshots.userId, uid)).orderBy(desc(noteSnapshots.updatedAt)).limit(1);
      if (latestNotes.length > 0) await scrubRow(latestNotes[0], noteSnapshots);
    }
  } catch (err) {
    console.error('Failed to strip removed member assignments:', err);
  }
}

router.delete('/:projectId/members/:memberId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const memberId = parseInt(req.params.memberId, 10);

    const project = await db.select().from(projects).where(eq(projects.id, projectId));
    if (project.length === 0) return res.status(404).json({ error: 'Project not found' });
    if (project[0].ownerId !== req.userId!) {
      return res.status(403).json({ error: 'Only the owner can remove members' });
    }

    if (memberId === req.userId!) {
      return res.status(400).json({ error: 'Owners cannot remove themselves from the project' });
    }

    await db.delete(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, memberId)));

    await stripMemberAssignmentsFromSnapshots(projectId, memberId);

    const projectData = await serializeProject(projectId);
    res.json({ project: projectData, message: 'Member removed from project' });
  } catch (error) {
    console.error('Remove member error:', error);
    res.status(500).json({ error: 'Failed to remove member' });
  }
});

// Leave project (non-owner members)
router.post('/:projectId/leave', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);

    const project = await db.select().from(projects).where(eq(projects.id, projectId));
    if (project.length === 0) return res.status(404).json({ error: 'Project not found' });

    if (project[0].ownerId === req.userId!) {
      return res.status(400).json({ error: 'Owners cannot leave their own project. You can delete it instead.' });
    }

    await db.delete(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, req.userId!)));

    await stripMemberAssignmentsFromSnapshots(projectId, req.userId!);

    res.json({ success: true, message: 'Left the project successfully' });
  } catch (error) {
    console.error('Leave project error:', error);
    res.status(500).json({ error: 'Failed to leave project' });
  }
});

// Project member notes — list notes for a member in a project
router.get('/:projectId/members/:memberId/notes', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const targetUserId = parseInt(req.params.memberId, 10);
    if (!Number.isFinite(projectId) || !Number.isFinite(targetUserId)) {
      return res.status(400).json({ error: 'Invalid project or member ID' });
    }
    const membership = await db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, req.userId!)));
    if (membership.length === 0) return res.status(403).json({ error: 'Not a project member' });

    const [proj] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    const isOwner = proj?.ownerId === req.userId;

    const rows = await db
      .select({
        id: projectMemberNotes.id,
        content: projectMemberNotes.content,
        authorId: projectMemberNotes.authorId,
        targetUserId: projectMemberNotes.targetUserId,
        createdAt: projectMemberNotes.createdAt,
        updatedAt: projectMemberNotes.updatedAt,
        authorName: users.name,
        authorEmail: users.email,
      })
      .from(projectMemberNotes)
      .leftJoin(users, eq(users.id, projectMemberNotes.authorId))
      .where(and(eq(projectMemberNotes.projectId, projectId), eq(projectMemberNotes.targetUserId, targetUserId)))
      .orderBy(desc(projectMemberNotes.createdAt));

    res.json({
      notes: rows.map(r => ({
        id: r.id,
        content: r.content,
        authorId: r.authorId,
        authorName: r.authorName || r.authorEmail?.split('@')[0] || 'Member',
        targetUserId: r.targetUserId,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        canEdit: r.authorId === req.userId,
        canDelete: r.authorId === req.userId || isOwner,
      })),
    });
  } catch (error) {
    console.error('Get project member notes error:', error);
    res.status(500).json({ error: 'Failed to load member notes' });
  }
});

// Project member notes — add a note on a project member
router.post('/:projectId/members/:memberId/notes', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const targetUserId = parseInt(req.params.memberId, 10);
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!Number.isFinite(projectId) || !Number.isFinite(targetUserId) || !content) {
      return res.status(400).json({ error: 'Valid project, member, and note content are required' });
    }
    const [requester] = await db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, req.userId!)));
    if (!requester) return res.status(403).json({ error: 'Not a project member' });
    if (requester.role === 'view' || requester.role === 'member') {
      return res.status(403).json({ error: 'View-only members cannot add member notes' });
    }

    const [targetMembership] = await db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, targetUserId)));
    if (!targetMembership) return res.status(404).json({ error: 'Target user is not in this project' });

    const [inserted] = await db
      .insert(projectMemberNotes)
      .values({
        projectId,
        targetUserId,
        authorId: req.userId!,
        content,
      })
      .returning();

    const [author] = await db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, req.userId!))
      .limit(1);

    res.status(201).json({
      note: {
        ...inserted,
        authorName: author?.name || author?.email?.split('@')[0] || 'You',
        canEdit: true,
        canDelete: true,
      },
    });
  } catch (error) {
    console.error('Create project member note error:', error);
    res.status(500).json({ error: 'Failed to create member note' });
  }
});

// Project member notes — edit own note
router.patch('/:projectId/members/:memberId/notes/:noteId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const targetUserId = parseInt(req.params.memberId, 10);
    const noteId = parseInt(req.params.noteId, 10);
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!content) return res.status(400).json({ error: 'Note content is required' });

    const [existing] = await db
      .select()
      .from(projectMemberNotes)
      .where(
        and(
          eq(projectMemberNotes.id, noteId),
          eq(projectMemberNotes.projectId, projectId),
          eq(projectMemberNotes.targetUserId, targetUserId),
        ),
      )
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Member note not found' });
    if (existing.authorId !== req.userId) {
      return res.status(403).json({ error: 'Only the note author can edit this note' });
    }

    const [updated] = await db
      .update(projectMemberNotes)
      .set({ content, updatedAt: new Date().toISOString() })
      .where(eq(projectMemberNotes.id, noteId))
      .returning();
    res.json({ note: updated });
  } catch (error) {
    console.error('Update project member note error:', error);
    res.status(500).json({ error: 'Failed to update member note' });
  }
});

// Project member notes — delete own note (or owner)
router.delete('/:projectId/members/:memberId/notes/:noteId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const targetUserId = parseInt(req.params.memberId, 10);
    const noteId = parseInt(req.params.noteId, 10);

    const [existing] = await db
      .select()
      .from(projectMemberNotes)
      .where(
        and(
          eq(projectMemberNotes.id, noteId),
          eq(projectMemberNotes.projectId, projectId),
          eq(projectMemberNotes.targetUserId, targetUserId),
        ),
      )
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Member note not found' });

    const [proj] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (existing.authorId !== req.userId && proj?.ownerId !== req.userId) {
      return res.status(403).json({ error: 'Only the author or project owner can delete this note' });
    }

    await db.delete(projectMemberNotes).where(eq(projectMemberNotes.id, noteId));
    res.json({ success: true });
  } catch (error) {
    console.error('Delete project member note error:', error);
    res.status(500).json({ error: 'Failed to delete member note' });
  }
});

// Project chat - get messages
router.get('/:projectId/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    if (!(await hasProjectChatAccess(projectId, req.userId!))) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    const tier = project?.ownerId ? (await resolveEffectiveUserPlan(project.ownerId)).tier : 'free';

    let retentionFilter = '';
    if (tier === 'free') {
      retentionFilter = ` AND pcm.created_at >= NOW() - INTERVAL '30 days'`;
    } else if (tier === 'premium') {
      retentionFilter = ` AND pcm.created_at >= NOW() - INTERVAL '365 days'`;
    }

    const result = await pool.query(
      `SELECT pcm.id, pcm.user_id as "userId", pcm.message, pcm.created_at as "createdAt", u.name as "authorName",
              pcm.attachment_name as "attachmentName", pcm.attachment_type as "attachmentType",
              pcm.attachment_size as "attachmentSize", pcm.linked_type as "linkedType",
              pcm.linked_id as "linkedId", pcm.linked_title as "linkedTitle", pcm.linked_column as "linkedColumn"
       FROM project_chat_messages pcm
       INNER JOIN users u ON u.id = pcm.user_id
       WHERE pcm.project_id = $1${retentionFilter}
       ORDER BY pcm.created_at ASC
       LIMIT 200`,
      [projectId]
    );
    // attachment_data stays in the DB — expose an authenticated URL instead so
    // the message list never ships megabytes of base64.
    res.json({
      messages: result.rows.map((row: any) => ({
        ...row,
        attachmentUrl: row.attachmentName ? `/api/projects/${projectId}/chat/message/${row.id}/attachment` : null,
      })),
    });
  } catch (error) {
    console.error('Get project chat error:', error);
    res.status(500).json({ error: 'Failed to get messages' });
  }
});

// Project chat - download an attachment
router.get('/:projectId/chat/message/:messageId/attachment', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const messageId = parseInt(req.params.messageId, 10);
    if (!(await hasProjectChatAccess(projectId, req.userId!))) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const result = await pool.query(
      `SELECT attachment_name, attachment_type, attachment_data
       FROM project_chat_messages
       WHERE id = $1 AND project_id = $2`,
      [messageId, projectId]
    );
    const row = result.rows[0];
    if (!row || !row.attachment_data) return res.status(404).json({ error: 'Attachment not found' });

    const mimeType = row.attachment_type || 'application/octet-stream';
    const fileName = sanitizeChatFilename(row.attachment_name || 'file');
    const isInline = INLINE_MIME_PREFIXES.some(prefix => mimeType.startsWith(prefix));
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `${isInline ? 'inline' : 'attachment'}; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'private, max-age=604800');
    res.end(Buffer.from(row.attachment_data, 'base64'));
  } catch (error) {
    console.error('Download project chat attachment error:', error);
    res.status(500).json({ error: 'Failed to get attachment' });
  }
});

// Project chat - send a message (multipart so a file/image can ride along)
router.post('/:projectId/chat', requireAuth, handleChatUpload, async (req: any, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    if (!(await hasProjectChatAccess(projectId, req.userId!))) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const text = String(req.body?.message ?? '').trim();
    const file = req.file as Express.Multer.File | undefined;
    const linkedTypeRawPre = String(req.body?.linkedType ?? '').trim();
    const hasValidLinkPre = Boolean((linkedTypeRawPre === 'task' || linkedTypeRawPre === 'note') && String(req.body?.linkedId ?? '').trim());
    if (!text && !file && !hasValidLinkPre) {
      return res.status(400).json({ error: 'Message is required' });
    }
    if (file) {
      const maxMb = await getSettingNumber('max_attachment_mb', 25);
      if (file.size > Math.max(1, maxMb) * 1024 * 1024) {
        return res.status(413).json({
          error: 'FILE_TOO_LARGE',
          message: `Attachment exceeds the ${maxMb} MB limit`,
          limitMb: maxMb,
        });
      }
    }

    const linkedTypeRaw = String(req.body?.linkedType ?? '').trim();
    const linkedType = linkedTypeRaw === 'task' || linkedTypeRaw === 'note' ? linkedTypeRaw : null;
    const linkedId = linkedType ? String(req.body?.linkedId ?? '').trim() : '';
    const linkedTitle = linkedType ? String(req.body?.linkedTitle ?? '').trim().slice(0, 300) : null;
    const linkedColumn = linkedType ? String(req.body?.linkedColumn ?? '').trim().slice(0, 120) || null : null;
    // Without an id there is nothing to link to.
    const useLink = Boolean(linkedType && linkedId);

    const result = await pool.query(
      `INSERT INTO project_chat_messages
         (project_id, user_id, message, attachment_name, attachment_type, attachment_size, attachment_data,
          linked_type, linked_id, linked_title, linked_column)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, user_id as "userId", message, created_at as "createdAt",
                 attachment_name as "attachmentName", attachment_type as "attachmentType",
                 attachment_size as "attachmentSize", linked_type as "linkedType",
                 linked_id as "linkedId", linked_title as "linkedTitle", linked_column as "linkedColumn"`,
      [
        projectId,
        req.userId!,
        text || (file ? file.originalname : ''),
        file ? sanitizeChatFilename(file.originalname) : null,
        file ? file.mimetype : null,
        file ? file.size : null,
        file ? file.buffer.toString('base64') : null,
        useLink ? linkedType : null,
        useLink ? linkedId : null,
        useLink ? linkedTitle : null,
        useLink ? linkedColumn : null,
      ]
    );
    const msg: any = result.rows[0];
    if (file) {
      // Best-effort disk copy for parity with ticket uploads; the DB copy above
      // is what actually gets served.
      try {
        const dir = process.env.VERCEL === '1'
          ? path.join('/tmp', 'uploads', 'project-chat')
          : path.join(process.cwd(), 'uploads', 'project-chat');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const ext = path.extname(sanitizeChatFilename(file.originalname)).replace(/[^a-zA-Z0-9.]/g, '');
        fs.writeFileSync(path.join(dir, `${msg.id}${ext}`), file.buffer);
      } catch { /* DB copy is the source of truth */ }
    }
    const userResult = await pool.query(`SELECT name FROM users WHERE id = $1`, [req.userId!]);
    res.json({
      message: {
        ...msg,
        authorName: userResult.rows[0]?.name || 'Unknown',
        attachmentUrl: msg.attachmentName ? `/api/projects/${projectId}/chat/message/${msg.id}/attachment` : null,
      },
    });
  } catch (error) {
    console.error('Send project chat error:', error);
    res.status(500).json({ error: 'Failed to send message' });
  }
});

// Apply (push/copy) a project task or note onto selected other project members' boards
router.post('/:projectId/apply-item', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    if (!Number.isFinite(projectId)) {
      return res.status(400).json({ error: 'Invalid project ID' });
    }

    const membership = await db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, req.userId!)));
    if (membership.length === 0) {
      return res.status(403).json({ error: 'Only members of this project can apply items to project users' });
    }

    const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!project) return res.status(404).json({ error: 'Project not found' });

    const kind = req.body?.kind === 'note' ? 'note' : 'task';
    const rawItem = req.body?.item;
    if (!rawItem || !String(rawItem.title || '').trim()) {
      return res.status(400).json({ error: 'Item details and title are required' });
    }

    const requestedIds: number[] = Array.isArray(req.body?.targetUserIds)
      ? Array.from(
          new Set<number>(
            req.body.targetUserIds
              .map((v: unknown) => parseInt(String(v), 10))
              .filter((n: number) => Number.isFinite(n) && n !== req.userId!),
          ),
        )
      : [];
    if (requestedIds.length === 0) {
      return res.status(400).json({ error: 'Select at least one other project member' });
    }

    const validMemberRows = await db
      .select({ userId: projectMembers.userId })
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), inArray(projectMembers.userId, requestedIds)));
    const validRecipientIds = validMemberRows.map(r => r.userId);
    if (validRecipientIds.length === 0) {
      return res.status(400).json({ error: 'Selected recipients are not members of this project' });
    }

    const [sender] = await db.select().from(users).where(eq(users.id, req.userId!)).limit(1);
    const senderName = sender?.name || sender?.email?.split('@')[0] || 'Teammate';
    const now = new Date().toISOString();
    const defaultProjTodoCol = `col-proj-${projectId}-to-do`;

    const buildRecipientBoard = (rawSnapshot: string | undefined) => {
      let parsed: any = null;
      if (rawSnapshot) {
        try { parsed = JSON.parse(rawSnapshot); } catch { parsed = null; }
      }
      const columns: any[] = Array.isArray(parsed?.columns) ? [...parsed.columns] : [
        { id: 'col-1', title: 'To Do', order: 0, color: '#ef4444', projectId: null },
        { id: 'col-2', title: 'In Progress', order: 1, color: '#eab308', projectId: null },
        { id: 'col-3', title: 'Done', order: 2, color: '#22c55e', projectId: null },
      ];
      const hasProjCols = columns.some(c => c.projectId === projectId);
      if (!hasProjCols) {
        columns.push(
          { id: `col-proj-${projectId}-to-do`, title: 'To Do', order: columns.length, color: '#ef4444', projectId },
          { id: `col-proj-${projectId}-in-progress`, title: 'In Progress', order: columns.length + 1, color: '#eab308', projectId },
          { id: `col-proj-${projectId}-done`, title: 'Done', order: columns.length + 2, color: '#22c55e', projectId },
        );
      }
      const targetCol =
        (rawItem.columnId && columns.some(c => c.id === rawItem.columnId) ? rawItem.columnId : null) ||
        columns.find(c => c.projectId === projectId)?.id ||
        defaultProjTodoCol;
      const tasks: any[] = Array.isArray(parsed?.tasks) ? [...parsed.tasks] : [];
      const clonedItem = {
        id: crypto.randomUUID(),
        title: String(rawItem.title || '').trim(),
        description: String(rawItem.description || ''),
        status: rawItem.status || 'to_do',
        priority: rawItem.priority || 'medium',
        labels: Array.isArray(rawItem.labels) ? rawItem.labels : [],
        subtasks: Array.isArray(rawItem.subtasks)
          ? rawItem.subtasks.map((st: any) => ({ ...st, id: crypto.randomUUID() }))
          : [],
        checklists: Array.isArray(rawItem.checklists)
          ? rawItem.checklists.map((cl: any) => ({
              ...cl,
              id: crypto.randomUUID(),
              items: Array.isArray(cl.items)
                ? cl.items.map((it: any) => ({ ...it, id: crypto.randomUUID() }))
                : [],
            }))
          : [],
        duration: Number(rawItem.duration) || 0,
        startDate: rawItem.startDate || undefined,
        startTime: rawItem.startTime || undefined,
        dueDate: rawItem.dueDate || undefined,
        dueTime: rawItem.dueTime || undefined,
        projectId,
        projectName: project.name,
        columnId: targetCol,
        order: tasks.filter(t => t.columnId === targetCol).length,
        createdAt: now,
        updatedAt: now,
        attachments: [],
        images: [],
        comments: Array.isArray(rawItem.comments)
          ? rawItem.comments.map((c: any) => ({ ...c, id: crypto.randomUUID() }))
          : [],
        activityLog: [
          ...(Array.isArray(rawItem.activityLog) ? rawItem.activityLog : []),
          {
            id: crypto.randomUUID(),
            text: `Applied to your ${kind}s by ${senderName} in "${project.name}"`,
            createdAt: now,
            actor: senderName,
          },
        ],
      };
      tasks.push(clonedItem);
      return {
        board: { id: parsed?.id || 'default', title: parsed?.title || (kind === 'note' ? 'My Notes' : 'My Tasks'), columns, tasks },
        itemId: clonedItem.id,
      };
    };

    for (const recipientId of validRecipientIds) {
      if (kind === 'note') {
        const [latest] = await db
          .select()
          .from(noteSnapshots)
          .where(eq(noteSnapshots.userId, recipientId))
          .orderBy(desc(noteSnapshots.updatedAt))
          .limit(1);
        const { board, itemId } = buildRecipientBoard(latest?.snapshot);
        await db.insert(noteSnapshots).values({
          userId: recipientId,
          snapshot: JSON.stringify(board),
        });
        await db.insert(userNotifications).values({
          userId: recipientId,
          type: 'project_item_applied',
          title: 'Shared project note',
          message: `${senderName} applied note "${rawItem.title}" to you in "${project.name}".`,
          data: JSON.stringify({ projectId, projectName: project.name, kind: 'note', itemId }),
          read: false,
        } as any);
      } else {
        const [latest] = await db
          .select()
          .from(boardSnapshots)
          .where(eq(boardSnapshots.userId, recipientId))
          .orderBy(desc(boardSnapshots.updatedAt))
          .limit(1);
        const { board, itemId } = buildRecipientBoard(latest?.snapshot);
        await db.delete(boardSnapshots).where(eq(boardSnapshots.userId, recipientId));
        await db.insert(boardSnapshots).values({
          userId: recipientId,
          snapshot: JSON.stringify(board),
        });
        await db.insert(userNotifications).values({
          userId: recipientId,
          type: 'project_item_applied',
          title: 'Shared project task',
          message: `${senderName} applied task "${rawItem.title}" to you in "${project.name}".`,
          data: JSON.stringify({ projectId, projectName: project.name, kind: 'task', itemId }),
          read: false,
        } as any);
      }
    }

    res.json({
      appliedCount: validRecipientIds.length,
      recipients: validRecipientIds,
      message: `Applied ${kind} to ${validRecipientIds.length} project member(s).`,
    });
  } catch (error) {
    console.error('Apply project item error:', error);
    res.status(500).json({ error: 'Failed to apply item to project users' });
  }
});

export default router;
