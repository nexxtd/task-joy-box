import { randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { addDays, format, subMinutes } from 'date-fns';
import type { db as plannerDb } from '../server/db.js';
import {
  boardSnapshots, milestones, noteSnapshots, projectChatMessages, projectMembers,
  projects, users, userSettings,
} from '../shared/schema.js';
import { emptyBoard } from '../src/data/initialBoard.js';
import type { Board, Task } from '../src/types/board.js';

export async function seedDemo(db: typeof plannerDb) {
  const now = new Date();
  const day = (offset: number) => format(addDays(now, offset), 'yyyy-MM-dd');
  const ago = (minutes: number) => subMinutes(now, minutes).toISOString();
  const password = randomBytes(12).toString('base64url');
  const people = await Promise.all(['Avery Chen', 'Maya Patel', 'Leo Brooks', 'Sam Rivera'].map(async name => ({
    name, email: name.split(' ')[0].toLowerCase() + '@example.test',
    passwordHash: await bcrypt.hash(password, 10), emailVerified: true,
    createdAt: ago(60 * 24 * 14), subscriptionTier: 'pro', subscriptionStatus: 'active',
    subscriptionEndsAt: addDays(now, 30).toISOString(),
  })));

  return db.transaction(async tx => {
    const accounts = await tx.insert(users).values(people)
      .returning({ id: users.id, name: users.name, email: users.email });
    await tx.insert(userSettings).values(accounts.map(({ id }) => ({
      userId: id, language: 'en', tutorialCompleted: true, emailNotifs: false,
      weeklyAiSummary: false, theme: 'light', accentColor: '#5458EE', accentHsl: '239 82% 63%',
    })));
    const [avery, maya, leo, sam] = accounts;
    const [project] = await tx.insert(projects).values({
      name: 'City Guide Launch', color: '#0d9488', ownerId: avery.id, createdAt: ago(60 * 24 * 6),
      description: 'Publish a pocket guide to independent bookshops, cafés and galleries along the river.',
      inviteCode: randomBytes(16).toString('hex'),
    }).returning();
    const projectId = project.id;
    await tx.insert(projectMembers).values([
      { projectId, userId: avery.id, role: 'owner' },
      { projectId, userId: maya.id, role: 'edit' },
      { projectId, userId: leo.id, role: 'view' },
    ]);
    await tx.insert(milestones).values([
      { projectId, name: 'Walking route approved', date: day(-1), completed: true },
      { projectId, name: 'Send final proof to printer', date: day(4) },
      { projectId, name: 'Release the guide', date: day(7) },
    ]);
    await tx.insert(projectChatMessages).values([
      { projectId, userId: leo.id, message: 'The full walk took 42 minutes, including the detour through the garden.', createdAt: ago(72) },
      { projectId, userId: maya.id, message: 'Let’s keep the garden stop. I got a great photo of the archway.', createdAt: ago(55) },
      { projectId, userId: avery.id, message: 'Agreed. I’ll update the route description before we send the proof.', createdAt: ago(40) },
    ]);

    const item = (title: string, description: string, details: Partial<Task> = {}): Task => ({
      id: randomUUID(), title, description, columnId: 'col-to-do', order: 0, priority: 'medium',
      status: 'to_do', labels: [], checklists: [], subtasks: [], createdAt: ago(2880), updatedAt: ago(40),
      ...details,
    });
    const assigned = ({ id, name }: typeof avery, column = 'to-do') => ({
      projectId, projectName: project.name, columnId: `col-proj-${projectId}-${column}`,
      assignedToUserId: id, assignedToUserName: name, assignedToUserIds: [id], assignedToUsers: [{ id, name }],
    });
    const teamTasks = [
      item('Review the print proof', 'Check the production file at actual size. Send the printer a single list of corrections.', {
        ...assigned(avery), dueDate: day(2), dueTime: '14:00', duration: 45, priority: 'high',
        labels: [{ id: 'print', name: 'Print', color: 'purple' }],
        checklists: [{
          id: randomUUID(), title: 'Proof checks',
          items: ['Verify the page count', 'Scan both QR codes', 'Check the map at print size'].map((text, i) =>
            ({ id: randomUUID(), text, completed: i === 0 })),
        }],
        comments: [{ id: randomUUID(), text: 'The new map key is on page 4.', authorId: maya.id, authorName: maya.name, createdAt: ago(43) }],
      }),
      item('Update the walking route', 'Add the garden entrance after Riverside Books and allow 45 minutes for the walk.', {
        ...assigned(avery, 'in-progress'), status: 'in_progress', dueDate: day(1), duration: 30,
      }),
      item('Choose cover photography', 'Compare the garden archway and the riverside view. Leave room for the title.', {
        ...assigned(maya, 'in-progress'), status: 'in_progress', order: 1, dueDate: day(1), duration: 60,
        labels: [{ id: 'design', name: 'Design', color: 'blue' }],
      }),
      item('Confirm opening hours', 'Call each location and check the weekend schedule.', {
        ...assigned(leo, 'done'), status: 'completed', completed: true, completedAt: ago(110), duration: 25,
      }),
    ];
    const teamNotes = [
      item('Launch day briefing', 'Meet at Riverside Books at 9 am. Maya will set up the display. Leo will lead the first walk at 10 am. Save 25 copies for the library.', {
        ...assigned(avery), priority: 'high',
      }),
      item('Photo direction', 'Use natural light and warm tones. Pair each storefront with one close-up of a local detail, like the hand-painted bookshop sign.', {
        ...assigned(maya, 'in-progress'), status: 'in_progress',
      }),
    ];

    for (const account of accounts) {
      const personalOnly = account.id === sam.id;
      const board = (title: string, personal: Task, team: Task[]): Board => ({
        ...emptyBoard, title,
        columns: personalOnly ? emptyBoard.columns : [
          ...emptyBoard.columns,
          ...emptyBoard.columns.map(col => ({ ...col, projectId, id: col.id.replace('col-', `col-proj-${projectId}-`) })),
        ],
        tasks: personalOnly ? [personal] : [personal, ...team],
      });
      const tasks = board('My Tasks', item('Return library books', 'Drop the books off on the way home.', {
        priority: 'low', dueDate: day(2), duration: 15,
      }), teamTasks);
      const notes = board('My Notes', item('Weekend ideas', 'Visit the flower market, then try the pottery workshop on Oak Street.'), teamNotes);
      await tx.insert(boardSnapshots).values({ userId: account.id, snapshot: JSON.stringify(tasks) });
      await tx.insert(noteSnapshots).values({ userId: account.id, snapshot: JSON.stringify(notes) });
    }
    return { accounts, password };
  });
}
