import { pool } from './db.js';

export async function initDatabase() {
  try {
    console.log('Initializing database tables...');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS dashboard_usage_events (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        widget_type TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS dashboard_usage_events_user_date_idx
        ON dashboard_usage_events(user_id, created_at);
    `);

    // Widget grid layouts (Dashboard / Insights) persisted per user + surface.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_widget_layouts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        layout_key TEXT NOT NULL,
        layout_json TEXT NOT NULL,
        customized BOOLEAN DEFAULT FALSE NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS user_widget_layouts_user_key_idx
        ON user_widget_layouts(user_id, layout_key);
      ALTER TABLE user_widget_layouts ENABLE ROW LEVEL SECURITY;
    `);
    
    // First, check if support_tickets table exists
    const checkSupportTickets = await pool.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables
        WHERE table_schema = 'public'
        AND table_name = 'support_tickets'
      );
    `);
    
    if (!checkSupportTickets.rows[0].exists) {
      console.log('Creating support tickets tables...');
      
      // Create support_tickets table
      await pool.query(`
        CREATE TABLE support_tickets (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          type TEXT NOT NULL,
          subject TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'open',
          staff_replied BOOLEAN NOT NULL DEFAULT FALSE,
          closed_at TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
      `);

      // Create ticket_messages table
      await pool.query(`
        CREATE TABLE ticket_messages (
          id SERIAL PRIMARY KEY,
          ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
          sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          sender_type TEXT NOT NULL,
          message TEXT NOT NULL,
          read_by_user BOOLEAN NOT NULL DEFAULT FALSE,
          read_by_staff BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
      `);

      // Create indexes for better performance
      await pool.query(`CREATE INDEX support_tickets_user_id_idx ON support_tickets(user_id);`);
      await pool.query(`CREATE INDEX support_tickets_status_idx ON support_tickets(status);`);
      await pool.query(`CREATE INDEX ticket_messages_ticket_id_idx ON ticket_messages(ticket_id);`);
      await pool.query(`CREATE INDEX ticket_messages_sender_id_idx ON ticket_messages(sender_id);`);
      
      console.log('Support tickets tables created successfully!');
    }

    // Create board_snapshots table if it doesn't exist
    await pool.query(`
      CREATE TABLE IF NOT EXISTS organizations (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        max_seats INTEGER NOT NULL DEFAULT 1,
        current_seats INTEGER NOT NULL DEFAULT 1,
        tier TEXT NOT NULL DEFAULT 'premium',
        status TEXT NOT NULL DEFAULT 'active',
        join_code TEXT,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS join_code TEXT;

      CREATE TABLE IF NOT EXISTS organization_members (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'member',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS org_members_user_id_idx ON organization_members(user_id);
      CREATE INDEX IF NOT EXISTS org_members_org_id_idx ON organization_members(organization_id);

      CREATE TABLE IF NOT EXISTS organization_groups (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        parent_id INTEGER,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#3b82f6',
        icon TEXT NOT NULL DEFAULT 'Folder',
        join_code TEXT NOT NULL,
        code_expires_at TIMESTAMP,
        code_max_uses INTEGER,
        code_uses INTEGER NOT NULL DEFAULT 0,
        code_active BOOLEAN NOT NULL DEFAULT TRUE,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS org_groups_org_id_idx ON organization_groups(organization_id);
      CREATE INDEX IF NOT EXISTS org_groups_join_code_idx ON organization_groups(join_code);

      CREATE TABLE IF NOT EXISTS organization_group_members (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        group_id INTEGER NOT NULL REFERENCES organization_groups(id) ON DELETE CASCADE,
        sub_group_id INTEGER,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS org_group_members_user_idx ON organization_group_members(user_id);
      CREATE INDEX IF NOT EXISTS org_group_members_group_idx ON organization_group_members(group_id);

      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS settings TEXT DEFAULT '{}';

      CREATE TABLE IF NOT EXISTS organization_group_admins (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        group_id INTEGER NOT NULL REFERENCES organization_groups(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS org_group_admins_unique_idx ON organization_group_admins(group_id, user_id);
      CREATE INDEX IF NOT EXISTS org_group_admins_org_idx ON organization_group_admins(organization_id);

      CREATE TABLE IF NOT EXISTS organization_member_notes (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS org_member_notes_target_idx ON organization_member_notes(organization_id, target_user_id);

      CREATE TABLE IF NOT EXISTS board_snapshots (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        snapshot TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);

    // Create index on user_id for faster lookups
    await pool.query(`
      CREATE INDEX IF NOT EXISTS board_snapshots_user_id_idx ON board_snapshots(user_id);
    `);

    // Create habits table if it doesn't exist
    await pool.query(`
      CREATE TABLE IF NOT EXISTS habits (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Personal',
        color TEXT NOT NULL DEFAULT 'primary',
        pinned BOOLEAN DEFAULT FALSE,
        streak INTEGER NOT NULL DEFAULT 0,
        completed_days TEXT NOT NULL DEFAULT '[]',
        daily_target INTEGER DEFAULT 1,
        daily_logs TEXT DEFAULT '{}',
        target_period TEXT DEFAULT 'daily',
        daily_time INTEGER,
        duration_days INTEGER,
        display_order INTEGER DEFAULT 0,
        checklists TEXT NOT NULL DEFAULT '[]',
        subtasks TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'to_do',
        project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
        column_id INTEGER,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS habits_user_id_idx ON habits(user_id);
    `);
    // Check if 'goals' table exists before creating the index
    const checkGoalsTable = await pool.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables
        WHERE table_schema = 'public'
        AND table_name = 'goals'
      );
    `);
    if (checkGoalsTable.rows[0].exists) {
      await pool.query(`CREATE INDEX IF NOT EXISTS goals_user_id_idx ON goals(user_id);`);
    }

    // Check if 'notes' table exists before creating the index
    const checkNotesTable = await pool.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables
        WHERE table_schema = 'public'
        AND table_name = 'notes'
      );
    `);
    if (checkNotesTable.rows[0].exists) {
      await pool.query(`CREATE INDEX IF NOT EXISTS notes_user_id_idx ON notes(user_id);`);
    }

    await pool.query(`CREATE INDEX IF NOT EXISTS board_snapshots_updated_idx ON board_snapshots(updated_at);`);

    // Add energy level columns to user_settings if they don't exist
    const checkColumn = await pool.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'user_settings' AND column_name = 'energy_morning';
    `);

    if (checkColumn.rows.length === 0) {
      await pool.query(`
        ALTER TABLE user_settings 
        ADD COLUMN energy_morning TEXT DEFAULT 'medium',
        ADD COLUMN energy_afternoon TEXT DEFAULT 'high',
        ADD COLUMN energy_evening TEXT DEFAULT 'low';
      `);
      console.log('Added energy level columns to user_settings');
    }
    await pool.query(`ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS reduce_motion BOOLEAN DEFAULT FALSE;`).catch(() => {});

    // Add missing columns to goals table if they don't exist
    const checkGoalsColumns = await pool.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'goals' AND column_name = 'timeframe';
    `);

    if (checkGoalsColumns.rows.length === 0) {
      await pool.query(`
        ALTER TABLE goals 
        ADD COLUMN timeframe TEXT DEFAULT '1month',
        ADD COLUMN sub_goals TEXT DEFAULT '[]';
      `);
      console.log('Added timeframe and sub_goals columns to goals table');
    }

    // --- NEW COLUMN MIGRATIONS ---

    // Add missing task columns
    const addColumnIfNotExists = async (table: string, column: string, type: string) => {
      const check = await pool.query(`
        SELECT column_name FROM information_schema.columns 
        WHERE table_name = $1 AND column_name = $2;
      `, [table, column]);
      if (check.rows.length === 0) {
        await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${type};`);
        console.log(`Added ${column} to ${table}`);
      }
    };

    // Tasks table new columns
    await addColumnIfNotExists('tasks', 'due_time', 'TEXT');
    await addColumnIfNotExists('tasks', 'duration', 'INTEGER');
    await addColumnIfNotExists('tasks', 'sessions_needed', 'INTEGER DEFAULT 1');
    await addColumnIfNotExists('tasks', 'completed', 'BOOLEAN DEFAULT FALSE');
    await addColumnIfNotExists('tasks', 'completed_at', 'TEXT');
    await addColumnIfNotExists('tasks', 'assigned_to_user_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
    await addColumnIfNotExists('tasks', 'assigned_to_user_name', 'TEXT');

    // Habits table new columns
    await addColumnIfNotExists('habits', 'daily_time', 'INTEGER');
    await addColumnIfNotExists('habits', 'duration_days', 'INTEGER');
    await addColumnIfNotExists('habits', 'display_order', 'INTEGER DEFAULT 0');

    // Goals table new columns
    await addColumnIfNotExists('goals', 'category', "TEXT DEFAULT 'Personal'");
    await addColumnIfNotExists('goals', 'completed', 'BOOLEAN DEFAULT FALSE');
    await addColumnIfNotExists('goals', 'completed_at', 'TEXT');
    await addColumnIfNotExists('goals', 'checklists', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('goals', 'subtasks', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('goals', 'status', "TEXT DEFAULT 'to_do'");

    // Columns table new columns
    await addColumnIfNotExists('columns', 'icon', 'TEXT');
    await addColumnIfNotExists('notes', 'pinned', 'BOOLEAN DEFAULT FALSE');
    await addColumnIfNotExists('notes', 'checklists', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('notes', 'subtasks', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('notes', 'status', "TEXT DEFAULT 'to_do'");
    await addColumnIfNotExists('goals', 'pinned', 'BOOLEAN DEFAULT FALSE');
    await addColumnIfNotExists('habits', 'pinned', 'BOOLEAN DEFAULT FALSE');
    await addColumnIfNotExists('habits', 'checklists', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('habits', 'subtasks', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('habits', 'status', "TEXT DEFAULT 'to_do'");
    await addColumnIfNotExists('habits', 'daily_target', 'INTEGER DEFAULT 1');
    await addColumnIfNotExists('habits', 'daily_logs', "TEXT DEFAULT '{}'");
    await addColumnIfNotExists('habits', 'target_period', "TEXT DEFAULT 'daily'");

    // User settings table new columns
    await addColumnIfNotExists('user_settings', 'energy_tracker_enabled', 'BOOLEAN DEFAULT TRUE');
    await addColumnIfNotExists('user_settings', 'dashboard_shortcut', "TEXT DEFAULT '/projects'");
    await addColumnIfNotExists('user_settings', 'tutorial_completed', 'BOOLEAN DEFAULT FALSE');
    await addColumnIfNotExists('user_settings', 'font_size', "TEXT DEFAULT 'medium'");
    await addColumnIfNotExists('user_settings', 'location', "TEXT DEFAULT 'United States'");
    await addColumnIfNotExists('user_settings', 'do_not_disturb_enabled', 'BOOLEAN DEFAULT FALSE');
    await addColumnIfNotExists('user_settings', 'do_not_disturb_start', "TEXT DEFAULT '22:00'");
    await addColumnIfNotExists('user_settings', 'do_not_disturb_end', "TEXT DEFAULT '07:00'");
    await addColumnIfNotExists('user_settings', 'upcoming_task_reminders', 'BOOLEAN DEFAULT TRUE');
    await addColumnIfNotExists('user_settings', 'due_time_warning_enabled', 'BOOLEAN DEFAULT TRUE');
    await addColumnIfNotExists('user_settings', 'overdue_task_alerts_enabled', 'BOOLEAN DEFAULT TRUE');
    await addColumnIfNotExists('user_settings', 'daily_summary_enabled', 'BOOLEAN DEFAULT TRUE');
    await addColumnIfNotExists('user_settings', 'habit_reminders_enabled', 'BOOLEAN DEFAULT TRUE');
    await addColumnIfNotExists('user_settings', 'goal_deadline_alerts_enabled', 'BOOLEAN DEFAULT TRUE');
    await addColumnIfNotExists('user_settings', 'notification_sound_enabled', 'BOOLEAN DEFAULT TRUE');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS notification_history (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS notification_history_user_id_idx ON notification_history(user_id);`).catch(() => {});
    // Hot-FK indexes missing from the Drizzle-only path.
    const hotIndexes: Array<[string, string]> = [
      ['sessions', 'user_id'], ['boards', 'user_id'], ['columns', 'board_id'],
      ['tasks', 'board_id'], ['tasks', 'column_id'], ['labels', 'task_id'],
      ['checklists', 'task_id'], ['checklist_items', 'checklist_id'],
      ['goals', 'user_id'], ['goals', 'project_id'],
      ['notes', 'user_id'], ['notes', 'project_id'],
      ['transactions', 'user_id'],
      ['whiteboard_items', 'whiteboard_id'], ['whiteboard_connections', 'whiteboard_id'],
    ];
    for (const [tbl, col] of hotIndexes) {
      await pool.query(`CREATE INDEX IF NOT EXISTS ${tbl}_${col}_idx ON ${tbl}(${col});`).catch(() => {});
    }

    // --- WHITEBOARD TABLES ---
    console.log('Verifying whiteboard tables...');
    
    // Whiteboards table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS whiteboards (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);

    // Whiteboard Items table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS whiteboard_items (
        id SERIAL PRIMARY KEY,
        whiteboard_id INTEGER NOT NULL REFERENCES whiteboards(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        x INTEGER NOT NULL,
        y INTEGER NOT NULL,
        width INTEGER DEFAULT 200,
        height INTEGER DEFAULT 150,
        content TEXT,
        color TEXT,
        title TEXT,
        tasks TEXT,
        image_url TEXT,
        file_url TEXT,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);

    // Whiteboard Connections table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS whiteboard_connections (
        id SERIAL PRIMARY KEY,
        whiteboard_id INTEGER NOT NULL REFERENCES whiteboards(id) ON DELETE CASCADE,
        source_item_id INTEGER NOT NULL REFERENCES whiteboard_items(id) ON DELETE CASCADE,
        target_item_id INTEGER NOT NULL REFERENCES whiteboard_items(id) ON DELETE CASCADE,
        connection_type TEXT DEFAULT 'curved',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);

    console.log('Whiteboard tables verified');

    // --- DEEP FOCUS SESSIONS TABLE ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS deep_focus_sessions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        task_id TEXT,
        task_name TEXT NOT NULL,
        duration_minutes INTEGER NOT NULL,
        completed BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS deep_focus_sessions_user_id_idx ON deep_focus_sessions(user_id);
    `);
    console.log('Deep focus sessions table verified');

    // --- ENERGY LOGS TABLE (was only in drizzle/0003; fresh DBs had no table so every energy save 500'd) ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS energy_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        time_slot TEXT NOT NULL,
        energy_level TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_energy_logs_user_date ON energy_logs(user_id, date);`).catch(() => {});
    console.log('Energy logs table verified');

    // --- PROJECTS TABLES ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS projects (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        color TEXT NOT NULL DEFAULT '#3b82f6',
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        invite_code TEXT NOT NULL UNIQUE,
        archived BOOLEAN NOT NULL DEFAULT FALSE,
        completed BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS project_members (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'edit',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL,
        UNIQUE(project_id, user_id)
      );
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS project_members_user_id_idx ON project_members(user_id);
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS project_members_project_id_idx ON project_members(project_id);
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS project_join_requests (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL,
        UNIQUE(project_id, user_id)
      );
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS project_join_requests_project_id_idx ON project_join_requests(project_id);
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS project_join_requests_user_id_idx ON project_join_requests(user_id);
    `);
    console.log('Project tables verified');

    // --- UNIFIED TAGS TABLE (shared across notes, goals, habits, tasks) ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS tags (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS tags_user_id_idx ON tags(user_id);`);
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS tags_user_name_idx ON tags(user_id, lower(name));`);

    // One-time migration: copy old note_tags, goal_tags, habit_tags into unified tags table
    // (These legacy tables may not exist on fresh installs — skip silently if absent)
    for (const oldTable of ['note_tags', 'goal_tags', 'habit_tags']) {
      await pool.query(`
        INSERT INTO tags (user_id, name, color, created_at, updated_at)
        SELECT nt.user_id, nt.name, nt.color, nt.created_at, nt.updated_at
        FROM ${oldTable} nt
        WHERE NOT EXISTS (
          SELECT 1 FROM tags t WHERE t.user_id = nt.user_id AND lower(t.name) = lower(nt.name)
        );
      `).catch(() => {/* legacy table absent — no migration needed */});
    }

    // Drop old FK constraints if they still reference the legacy tag tables
    for (const { juncTable } of [
      { juncTable: 'note_tag_assignments' },
      { juncTable: 'goal_tag_assignments' },
      { juncTable: 'habit_tag_assignments' },
    ]) {
      await pool.query(`
        ALTER TABLE ${juncTable} DROP CONSTRAINT IF EXISTS ${juncTable}_tag_id_fkey;
      `).catch(() => {});
    }

    // Update junction table FK constraints to point to tags.id
    // (old tables' tag_id pointed to note_tags/goal_tags/habit_tags — we migrate IDs)
    for (const { juncTable, oldTagTable } of [
      { juncTable: 'note_tag_assignments', oldTagTable: 'note_tags' },
      { juncTable: 'goal_tag_assignments', oldTagTable: 'goal_tags' },
      { juncTable: 'habit_tag_assignments', oldTagTable: 'habit_tags' },
    ]) {
      await pool.query(`
        UPDATE ${juncTable} nta
        SET tag_id = t.id
        FROM ${oldTagTable} nt
        INNER JOIN tags t ON t.user_id = nt.user_id AND lower(t.name) = lower(nt.name)
        WHERE nta.tag_id = nt.id;
      `).catch(() => {/* legacy table absent — no migration needed */});

      // Re-add FK constraint pointing to the unified tags table
      await pool.query(`
        ALTER TABLE ${juncTable}
        ADD CONSTRAINT ${juncTable}_tag_id_fkey
        FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE;
      `).catch(() => {});
    }

    // Create junction tables if not exist (for features that may not have them yet)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS note_tag_assignments (
        id SERIAL PRIMARY KEY,
        note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        UNIQUE(note_id, tag_id)
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS note_tag_assignments_note_id_idx ON note_tag_assignments(note_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS note_tag_assignments_tag_id_idx ON note_tag_assignments(tag_id);`);

    // Task tag assignments table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS task_tag_assignments (
        id SERIAL PRIMARY KEY,
        task_id TEXT NOT NULL,
        tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        UNIQUE(task_id, tag_id)
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS task_tag_assignments_task_id_idx ON task_tag_assignments(task_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS task_tag_assignments_tag_id_idx ON task_tag_assignments(tag_id);`);
    console.log('Unified tags tables verified');

    // --- SUPPORT TICKETS TABLES ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS support_tickets (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        subject TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        staff_replied BOOLEAN NOT NULL DEFAULT FALSE,
        closed_at TEXT,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS ticket_messages (
        id SERIAL PRIMARY KEY,
        ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        sender_type TEXT NOT NULL,
        message TEXT NOT NULL,
        read_by_user BOOLEAN NOT NULL DEFAULT FALSE,
        read_by_staff BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);

    // Create indexes for better performance
    await pool.query(`CREATE INDEX IF NOT EXISTS support_tickets_user_id_idx ON support_tickets(user_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS support_tickets_status_idx ON support_tickets(status);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS ticket_messages_ticket_id_idx ON ticket_messages(ticket_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS ticket_messages_sender_id_idx ON ticket_messages(sender_id);`);
    
    console.log('Support tickets tables verified');

    // --- MILESTONES TABLE ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS milestones (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        date TEXT NOT NULL,
        description TEXT,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await addColumnIfNotExists('milestones', 'completed', 'BOOLEAN DEFAULT FALSE NOT NULL');
    await pool.query(`
      CREATE INDEX IF NOT EXISTS milestones_project_id_idx ON milestones(project_id);
    `);
    console.log('Milestones table verified');

    // --- PROJECT MEMBER NOTES TABLE ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS project_member_notes (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS project_member_notes_target_idx ON project_member_notes(project_id, target_user_id);
    `);

    // --- COUPON NEW COLUMNS ---
    await addColumnIfNotExists('coupons', 'restricted_to_plan', 'TEXT');
    await addColumnIfNotExists('coupons', 'start_date', 'TEXT');
    await addColumnIfNotExists('coupons', 'one_time_per_user', 'BOOLEAN DEFAULT FALSE');
    await addColumnIfNotExists('coupons', 'sort_order', 'INTEGER DEFAULT 0');

    // --- COUPON GROUPS TABLE ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS coupon_groups (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT 'hsl(var(--muted-foreground))',
        icon TEXT,
        sort_order INTEGER DEFAULT 0 NOT NULL,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await addColumnIfNotExists('coupons', 'group_id', 'INTEGER REFERENCES coupon_groups(id) ON DELETE SET NULL');
    console.log('Coupon groups table verified');

    // --- COUPON REDEMPTIONS TABLE ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS coupon_redemptions (
        id SERIAL PRIMARY KEY,
        coupon_id INTEGER NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS coupon_redemptions_coupon_id_idx ON coupon_redemptions(coupon_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS coupon_redemptions_user_id_idx ON coupon_redemptions(user_id);`);
    console.log('Coupon redemptions table verified');

    // --- PROJECT/COLUMN COLUMNS FOR NOTES, GOALS, HABITS ---
    await addColumnIfNotExists('notes', 'project_id', 'INTEGER REFERENCES projects(id) ON DELETE SET NULL');
    await addColumnIfNotExists('notes', 'column_id', 'INTEGER');
    await addColumnIfNotExists('goals', 'project_id', 'INTEGER REFERENCES projects(id) ON DELETE SET NULL');
    await addColumnIfNotExists('goals', 'column_id', 'INTEGER');
    await addColumnIfNotExists('habits', 'project_id', 'INTEGER REFERENCES projects(id) ON DELETE SET NULL');
    await addColumnIfNotExists('habits', 'column_id', 'INTEGER');
    console.log('Project/column columns added to notes, goals, habits');

    // --- CHECKLIST / SUBTASK / STATUS COLUMNS (goals, habits, notes) ---
    await addColumnIfNotExists('goals',  'checklists', "TEXT NOT NULL DEFAULT '[]'");
    await addColumnIfNotExists('goals',  'subtasks',   "TEXT NOT NULL DEFAULT '[]'");
    await addColumnIfNotExists('goals',  'status',     "TEXT NOT NULL DEFAULT 'to_do'");
    await addColumnIfNotExists('habits', 'checklists', "TEXT NOT NULL DEFAULT '[]'");
    await addColumnIfNotExists('habits', 'subtasks',   "TEXT NOT NULL DEFAULT '[]'");
    await addColumnIfNotExists('habits', 'status',     "TEXT NOT NULL DEFAULT 'to_do'");
    await addColumnIfNotExists('notes',  'checklists', "TEXT NOT NULL DEFAULT '[]'");
    await addColumnIfNotExists('notes',  'subtasks',   "TEXT NOT NULL DEFAULT '[]'");
    await addColumnIfNotExists('notes',  'status',     "TEXT NOT NULL DEFAULT 'to_do'");
    console.log('Checklist/subtask/status columns verified for goals, habits, notes');

    // --- JUNCTION TABLES (habit + goal assignments reference unified tags) ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS habit_tag_assignments (
        id SERIAL PRIMARY KEY,
        habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
        tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        UNIQUE(habit_id, tag_id)
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS habit_tag_assignments_habit_id_idx ON habit_tag_assignments(habit_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS habit_tag_assignments_tag_id_idx ON habit_tag_assignments(tag_id);`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS goal_tag_assignments (
        id SERIAL PRIMARY KEY,
        goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
        tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        UNIQUE(goal_id, tag_id)
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS goal_tag_assignments_goal_id_idx ON goal_tag_assignments(goal_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS goal_tag_assignments_tag_id_idx ON goal_tag_assignments(tag_id);`);
    console.log('Junction tables (habit + goal) verified');

    // --- ACTIVITY LOG TABLE ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS activity_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        entity_type TEXT NOT NULL,
        entity_id INTEGER NOT NULL,
        action TEXT NOT NULL,
        details TEXT,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS activity_logs_user_id_idx ON activity_logs(user_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS activity_logs_entity_idx ON activity_logs(entity_type, entity_id);`);
    console.log('Activity logs table verified');

    // --- NOTE AND GOAL SNAPSHOTS TABLES ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS note_snapshots (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        snapshot TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS note_snapshots_user_id_idx ON note_snapshots(user_id);
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS goal_snapshots (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        snapshot TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS goal_snapshots_user_id_idx ON goal_snapshots(user_id);
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS habit_snapshots (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        snapshot TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS habit_snapshots_user_id_idx ON habit_snapshots(user_id);
    `);
    console.log('Note, goal, and habit snapshot tables verified');

    // Task Templates
    await pool.query(`
      CREATE TABLE IF NOT EXISTS task_templates (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        description TEXT DEFAULT '',
        priority TEXT DEFAULT 'medium',
        duration INTEGER,
        start_date TEXT,
        start_time TEXT,
        due_date TEXT,
        due_time TEXT,
        project_id INTEGER,
        column_id TEXT,
        labels TEXT DEFAULT '[]',
        subtasks TEXT DEFAULT '[]',
        checklists TEXT DEFAULT '[]',
        images TEXT DEFAULT '[]',
        attachments TEXT DEFAULT '[]',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS task_templates_user_id_idx ON task_templates(user_id);`);
    await addColumnIfNotExists('task_templates', 'images', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('task_templates', 'attachments', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('task_templates', 'template_tags', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('task_templates', 'is_public', "BOOLEAN DEFAULT false NOT NULL");
    await addColumnIfNotExists('task_templates', 'share_code', "TEXT");
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS task_templates_share_code_idx ON task_templates(share_code) WHERE share_code IS NOT NULL;`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS note_templates (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        content TEXT DEFAULT '',
        color TEXT NOT NULL DEFAULT 'hsl(var(--card))',
        project_id INTEGER,
        column_id TEXT,
        tags TEXT DEFAULT '[]',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS note_templates_user_id_idx ON note_templates(user_id);`);
    await addColumnIfNotExists('note_templates', 'column_id', "TEXT");
    await addColumnIfNotExists('note_templates', 'tags', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('note_templates', 'description', "TEXT");
    await addColumnIfNotExists('note_templates', 'priority', "TEXT DEFAULT 'medium'");
    await addColumnIfNotExists('note_templates', 'duration', "INTEGER");
    await addColumnIfNotExists('note_templates', 'start_date', "TEXT");
    await addColumnIfNotExists('note_templates', 'start_time', "TEXT");
    await addColumnIfNotExists('note_templates', 'due_date', "TEXT");
    await addColumnIfNotExists('note_templates', 'due_time', "TEXT");
    await addColumnIfNotExists('note_templates', 'labels', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('note_templates', 'subtasks', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('note_templates', 'checklists', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('note_templates', 'images', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('note_templates', 'attachments', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('note_templates', 'template_tags', "TEXT DEFAULT '[]'");
    await addColumnIfNotExists('note_templates', 'is_public', "BOOLEAN DEFAULT false NOT NULL");
    await addColumnIfNotExists('note_templates', 'share_code', "TEXT");
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS note_templates_share_code_idx ON note_templates(share_code) WHERE share_code IS NOT NULL;`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS goal_templates (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        description TEXT DEFAULT '',
        priority TEXT DEFAULT 'medium',
        duration INTEGER,
        start_date TEXT,
        start_time TEXT,
        due_date TEXT,
        due_time TEXT,
        project_id INTEGER,
        column_id TEXT,
        labels TEXT DEFAULT '[]',
        subtasks TEXT DEFAULT '[]',
        checklists TEXT DEFAULT '[]',
        images TEXT DEFAULT '[]',
        attachments TEXT DEFAULT '[]',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS goal_templates_user_id_idx ON goal_templates(user_id);`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS habit_templates (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        description TEXT DEFAULT '',
        priority TEXT DEFAULT 'medium',
        duration INTEGER,
        start_date TEXT,
        start_time TEXT,
        due_date TEXT,
        due_time TEXT,
        project_id INTEGER,
        column_id TEXT,
        labels TEXT DEFAULT '[]',
        subtasks TEXT DEFAULT '[]',
        checklists TEXT DEFAULT '[]',
        images TEXT DEFAULT '[]',
        attachments TEXT DEFAULT '[]',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS habit_templates_user_id_idx ON habit_templates(user_id);`);
    console.log('Task templates table verified');
    console.log('Note templates table verified');
    console.log('Goal templates table verified');
    console.log('Habit templates table verified');

    // Project chat messages
    await pool.query(`
      CREATE TABLE IF NOT EXISTS project_chat_messages (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        message TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    // Attachments + task/note links on chat messages. Added as separate
    // ALTERs so existing installs pick the columns up without a wipe.
    await pool.query(`ALTER TABLE project_chat_messages ADD COLUMN IF NOT EXISTS attachment_name TEXT;`);
    await pool.query(`ALTER TABLE project_chat_messages ADD COLUMN IF NOT EXISTS attachment_type TEXT;`);
    await pool.query(`ALTER TABLE project_chat_messages ADD COLUMN IF NOT EXISTS attachment_size INTEGER;`);
    await pool.query(`ALTER TABLE project_chat_messages ADD COLUMN IF NOT EXISTS attachment_data TEXT;`);
    await pool.query(`ALTER TABLE project_chat_messages ADD COLUMN IF NOT EXISTS linked_type TEXT;`);
    await pool.query(`ALTER TABLE project_chat_messages ADD COLUMN IF NOT EXISTS linked_id TEXT;`);
    await pool.query(`ALTER TABLE project_chat_messages ADD COLUMN IF NOT EXISTS linked_title TEXT;`);
    await pool.query(`ALTER TABLE project_chat_messages ADD COLUMN IF NOT EXISTS linked_column TEXT;`);
    await pool.query(`CREATE INDEX IF NOT EXISTS project_chat_messages_project_id_idx ON project_chat_messages(project_id);`);
    console.log('Project chat messages table verified');

    // --- PENDING PAYMENTS (PayPal order intent tracking) ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS pending_payments (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        order_id TEXT NOT NULL UNIQUE,
        tier TEXT NOT NULL,
        plan_type TEXT,
        seats INTEGER,
        org_id INTEGER,
        coupon_id INTEGER,
        amount_cents INTEGER NOT NULL,
        status TEXT DEFAULT 'pending' NOT NULL,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS pending_payments_user_id_idx ON pending_payments(user_id);`);
    console.log('Pending payments table verified');

    // --- PRICING / BILLING (personal plans, receipts, FX rates) ---
    await addColumnIfNotExists('pending_payments', 'currency', 'TEXT');
    await addColumnIfNotExists('pending_payments', 'meta', 'TEXT');
    await addColumnIfNotExists('coupons', 'duration', "TEXT DEFAULT 'once'");
    await addColumnIfNotExists('coupons', 'duration_months', 'INTEGER');
    await addColumnIfNotExists('coupons', 'allowed_plans', 'TEXT');
    await addColumnIfNotExists('coupon_redemptions', 'device_id', 'TEXT');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS billing_subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        tier TEXT NOT NULL DEFAULT 'free',
        period TEXT NOT NULL DEFAULT 'monthly',
        currency TEXT NOT NULL DEFAULT 'USD',
        price_minor INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'active',
        current_period_start TEXT,
        current_period_end TEXT,
        cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
        pending_tier TEXT,
        pending_period TEXT,
        discount_kind TEXT,
        discount_label TEXT,
        discount_pct INTEGER,
        discount_amount_usd TEXT,
        discount_coupon_id INTEGER,
        discount_months_left INTEGER,
        discount_forever BOOLEAN NOT NULL DEFAULT FALSE,
        first_purchase_at TEXT,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE TABLE IF NOT EXISTS billing_receipts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        number TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL,
        tier TEXT NOT NULL,
        period TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'USD',
        subtotal_minor INTEGER NOT NULL DEFAULT 0,
        discount_minor INTEGER NOT NULL DEFAULT 0,
        credit_minor INTEGER NOT NULL DEFAULT 0,
        amount_minor INTEGER NOT NULL DEFAULT 0,
        code_label TEXT,
        provider TEXT NOT NULL DEFAULT 'paypal',
        provider_transaction_id TEXT,
        status TEXT NOT NULL DEFAULT 'paid',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS billing_receipts_user_id_idx ON billing_receipts(user_id);
      CREATE TABLE IF NOT EXISTS fx_rates (
        currency TEXT PRIMARY KEY,
        rate TEXT NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        overrides TEXT,
        source TEXT,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    console.log('Billing tables verified');

    // --- USER PROFILE COLUMNS ---
    await addColumnIfNotExists('users', 'location', 'TEXT');
    await addColumnIfNotExists('users', 'last_active_at', 'TIMESTAMP');
    await addColumnIfNotExists('users', 'email_verified', 'BOOLEAN DEFAULT FALSE');
    await addColumnIfNotExists('users', 'two_factor_enabled', 'BOOLEAN DEFAULT FALSE');
    console.log('User profile columns verified');

    // --- EMAIL VERIFICATION TOKENS ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS email_verification_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS email_verification_tokens_user_id_idx ON email_verification_tokens(user_id);`);
    console.log('Email verification tokens table verified');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS pending_signups (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        token TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS pending_signups_token_idx ON pending_signups(token);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS pending_signups_email_idx ON pending_signups(email);`);
    console.log('Pending signups table verified');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS two_factor_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS two_factor_tokens_user_id_idx ON two_factor_tokens(user_id);`);
    console.log('Two factor tokens table verified');

    // --- DASHBOARD WIDGET USAGE TABLE ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS dashboard_widget_usage (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        widget_type TEXT NOT NULL,
        count INTEGER DEFAULT 0 NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL,
        UNIQUE(user_id, widget_type)
      );
    `);
    console.log('Dashboard widget usage table verified');

    // --- TICKET MESSAGE ATTACHMENTS ---
    await addColumnIfNotExists('ticket_messages', 'attachment_url', 'TEXT');
    await addColumnIfNotExists('ticket_messages', 'attachment_name', 'TEXT');
    await addColumnIfNotExists('ticket_messages', 'attachment_type', 'TEXT');
    await addColumnIfNotExists('ticket_messages', 'attachment_size', 'INTEGER');

    // --- DOCUMENTS (Document Editor) ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS documents (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        task_id TEXT,
        task_title TEXT,
        title TEXT NOT NULL,
        content TEXT DEFAULT '' NOT NULL,
        file_name TEXT NOT NULL,
        file_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        file_url TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS documents_user_id_idx ON documents(user_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS documents_task_id_idx ON documents(task_id);`);
    console.log('Documents table verified');

    // --- PENDING USER CHANGES (admin approval workflow) ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS pending_user_changes (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        change_type TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        resolved_at TIMESTAMP
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS pending_user_changes_user_id_idx ON pending_user_changes(user_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS pending_user_changes_status_idx ON pending_user_changes(status);`);
    console.log('Pending user changes table verified');

    // --- USER NOTIFICATIONS ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_notifications (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        data TEXT,
        read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS user_notifications_user_id_idx ON user_notifications(user_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS user_notifications_read_idx ON user_notifications(read);`);
    console.log('User notifications table verified');

    // --- TASK ATTACHMENT OWNER (cross-user leak fix) ---
    await addColumnIfNotExists('task_attachments', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE CASCADE');
    await pool.query(`CREATE INDEX IF NOT EXISTS task_attachments_user_id_idx ON task_attachments(user_id);`).catch(() => {});
    // --- TASK ATTACHMENT BYTES (white images after refresh fix) ---
    // Disk uploads/ is ephemeral on Render/Vercel; file_data in Postgres
    // is the persistent source of truth served by GET /api/attachments/file/:id.
    await addColumnIfNotExists('task_attachments', 'file_data', 'TEXT');
    await addColumnIfNotExists('task_attachments', 'archived', 'BOOLEAN NOT NULL DEFAULT FALSE');
    await addColumnIfNotExists('task_attachments', 'archived_at', 'TEXT');
    await addColumnIfNotExists('task_attachments', 'archive_warning_sent', 'BOOLEAN NOT NULL DEFAULT FALSE');

    // --- USER PAUSED PERSONAL PLAN & NOTIFICATION SETTINGS ---
    await addColumnIfNotExists('users', 'paused_personal_tier', 'TEXT');
    await addColumnIfNotExists('users', 'paused_personal_status', 'TEXT');
    await addColumnIfNotExists('users', 'paused_personal_remaining_ms', 'TEXT');
    await addColumnIfNotExists('users', 'paused_personal_at', 'TEXT');
    await addColumnIfNotExists('user_settings', 'normal_alerts', 'BOOLEAN DEFAULT TRUE');
    await addColumnIfNotExists('user_settings', 'weekly_ai_summary', 'BOOLEAN DEFAULT TRUE');

    // --- EMAIL BROADCASTS (admin bulk email history) ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS email_broadcasts (
        id SERIAL PRIMARY KEY,
        subject TEXT NOT NULL,
        message TEXT NOT NULL,
        audience_filter TEXT,
        recipient_count INTEGER DEFAULT 0 NOT NULL,
        sent_count INTEGER DEFAULT 0 NOT NULL,
        failed_count INTEGER DEFAULT 0 NOT NULL,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS email_broadcasts_created_at_idx ON email_broadcasts(created_at);`).catch(() => {});
    console.log('Email broadcasts table verified');

    // --- CONNECTED ACCOUNTS (Integrations: ClickUp, etc.) ---
    await pool.query(`
      CREATE TABLE IF NOT EXISTS connected_accounts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        account_name TEXT,
        account_email TEXT,
        access_token TEXT NOT NULL,
        metadata TEXT DEFAULT '{}',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS connected_accounts_user_id_idx ON connected_accounts(user_id);`).catch(() => {});
    await pool.query(`CREATE INDEX IF NOT EXISTS connected_accounts_provider_idx ON connected_accounts(user_id, provider);`).catch(() => {});
    console.log('Connected accounts table verified');

    // --- REFERRALS + CREATOR PROGRAM ---
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS referral_codes (
          id SERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
          code TEXT NOT NULL UNIQUE,
          kind TEXT NOT NULL DEFAULT 'user',
          status TEXT NOT NULL DEFAULT 'active',
          reserved BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          retired_at TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS referral_codes_user_idx ON referral_codes(user_id, kind, status);
        CREATE TABLE IF NOT EXISTS referral_profiles (
          user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          credits INTEGER NOT NULL DEFAULT 0,
          show_name BOOLEAN NOT NULL DEFAULT FALSE,
          leaderboard_hidden BOOLEAN NOT NULL DEFAULT FALSE,
          notif_prefs TEXT NOT NULL DEFAULT '{}',
          device_id TEXT,
          creator_status TEXT,
          creator_months INTEGER,
          creator_cut_pct NUMERIC(6,2),
          reward_ends_at TEXT,
          reward_tier TEXT,
          reward_bank_days INTEGER NOT NULL DEFAULT 0,
          reward_warned_7d BOOLEAN NOT NULL DEFAULT FALSE,
          reward_warned_1d BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE TABLE IF NOT EXISTS referrals (
          id SERIAL PRIMARY KEY,
          referrer_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          referred_user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
          code TEXT NOT NULL,
          code_kind TEXT NOT NULL DEFAULT 'user',
          status TEXT NOT NULL DEFAULT 'joined',
          block_reason TEXT,
          discount_pct INTEGER NOT NULL DEFAULT 0,
          discount_used BOOLEAN NOT NULL DEFAULT FALSE,
          device_id TEXT,
          first_payment_at TIMESTAMP,
          first_payment_id TEXT,
          credits_awarded INTEGER NOT NULL DEFAULT 0,
          creator_months INTEGER,
          creator_cut_pct NUMERIC(6,2),
          admin_override BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE INDEX IF NOT EXISTS referrals_referrer_idx ON referrals(referrer_user_id, status);
        CREATE INDEX IF NOT EXISTS referrals_device_idx ON referrals(device_id);
        CREATE TABLE IF NOT EXISTS referral_credit_ledger (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          delta INTEGER NOT NULL,
          kind TEXT NOT NULL,
          description TEXT NOT NULL,
          referral_id INTEGER,
          reward_id INTEGER,
          payment_id TEXT,
          actor_user_id INTEGER,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE INDEX IF NOT EXISTS referral_credit_ledger_user_idx ON referral_credit_ledger(user_id, created_at);
        CREATE TABLE IF NOT EXISTS referral_rewards (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          tier TEXT NOT NULL,
          days INTEGER NOT NULL,
          cost INTEGER NOT NULL,
          active BOOLEAN NOT NULL DEFAULT TRUE,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE TABLE IF NOT EXISTS creator_applications (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          platforms TEXT NOT NULL,
          content_link TEXT NOT NULL,
          agreed_terms BOOLEAN NOT NULL DEFAULT FALSE,
          status TEXT NOT NULL DEFAULT 'pending',
          admin_note TEXT,
          decided_by INTEGER,
          decided_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE INDEX IF NOT EXISTS creator_applications_user_idx ON creator_applications(user_id, created_at);
        CREATE TABLE IF NOT EXISTS creator_earnings (
          id SERIAL PRIMARY KEY,
          creator_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          referral_id INTEGER,
          referred_user_id INTEGER,
          payment_id TEXT NOT NULL,
          kind TEXT NOT NULL DEFAULT 'earning',
          amount_paid_usd NUMERIC(12,2) NOT NULL DEFAULT 0,
          earning_usd NUMERIC(12,2) NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'held',
          available_at TIMESTAMP NOT NULL,
          ready_notified BOOLEAN NOT NULL DEFAULT FALSE,
          payout_id INTEGER,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS creator_earnings_payment_uniq ON creator_earnings(payment_id, creator_user_id, kind);
        CREATE INDEX IF NOT EXISTS creator_earnings_creator_idx ON creator_earnings(creator_user_id, status);
        CREATE TABLE IF NOT EXISTS creator_payouts (
          id SERIAL PRIMARY KEY,
          creator_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          amount_usd NUMERIC(12,2) NOT NULL,
          note TEXT,
          created_by INTEGER,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE TABLE IF NOT EXISTS referral_clicks (
          id SERIAL PRIMARY KEY,
          code TEXT NOT NULL,
          owner_user_id INTEGER,
          device_id TEXT,
          ip_hash TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE INDEX IF NOT EXISTS referral_clicks_owner_idx ON referral_clicks(owner_user_id, created_at);
        CREATE TABLE IF NOT EXISTS referral_devices (
          device_id TEXT PRIMARY KEY,
          account_user_id INTEGER,
          referred_user_id INTEGER,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE TABLE IF NOT EXISTS referral_signup_intents (
          email TEXT PRIMARY KEY,
          code TEXT,
          device_id TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE TABLE IF NOT EXISTS referral_audit_log (
          id SERIAL PRIMARY KEY,
          actor_user_id INTEGER,
          action TEXT NOT NULL,
          target_user_id INTEGER,
          amount TEXT,
          details TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE INDEX IF NOT EXISTS referral_audit_log_created_idx ON referral_audit_log(created_at);
        CREATE TABLE IF NOT EXISTS creator_kit_files (
          id SERIAL PRIMARY KEY,
          category TEXT NOT NULL,
          name TEXT NOT NULL,
          file_name TEXT NOT NULL,
          file_type TEXT NOT NULL,
          file_size INTEGER NOT NULL,
          file_data TEXT NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
      `);
      console.log('Referral tables verified');
    } catch (e) {
      console.error('Referral tables init failed:', (e as any)?.message || e);
    }

    // --- ENABLE ROW LEVEL SECURITY (Supabase lint compliance) ---
    // The app connects as the table owner (RLS bypassed), so no policies are
    // needed. Enabling RLS without permissive policies satisfies the linter
    // (0013 rls_disabled, 0024 permissive policies) and locks out any direct
    // PostgREST/anon access.
    const rlsTables = [
      'habit_tag_assignments', 'coupon_redemptions', 'habit_tags', 'goal_tags',
      'goal_tag_assignments', 'activity_logs', 'tags', 'task_tag_assignments',
      'task_templates', 'note_templates', 'goal_templates', 'habit_templates', 'note_snapshots', 'goal_snapshots',
      'habit_snapshots', 'project_chat_messages', 'coupon_groups', 'dashboard_widget_usage',
      'pending_payments', 'documents', 'connected_accounts', 'project_member_notes',
      // Server-only auth/secret tables flagged by Supabase linter
      // (0013 rls_disabled_in_public, 0023 sensitive_columns_exposed).
      // No permissive policies: app connects as table owner (RLS bypassed),
      // direct PostgREST/anon access stays denied.
      'email_verification_tokens', 'pending_signups', 'two_factor_tokens',
      'password_reset_tokens', 'sessions',
      // Referral program (server-only)
      'referral_codes', 'referral_profiles', 'referrals', 'referral_credit_ledger', 'referral_rewards',
      'creator_applications', 'creator_earnings', 'creator_payouts', 'referral_clicks', 'referral_devices',
      'referral_signup_intents', 'referral_audit_log', 'creator_kit_files',
    ];
    for (const tbl of rlsTables) {
      try {
        await pool.query(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY;`);
        await pool.query(`DROP POLICY IF EXISTS allow_all ON ${tbl};`);
        await pool.query(`DROP POLICY IF EXISTS service_all ON ${tbl};`);
        // Legacy permissive policies from migrations 0008/0012
        // (FOR ALL USING (true) / FOR INSERT WITH CHECK (true)).
        await pool.query(`DROP POLICY IF EXISTS "API server can access ${tbl}" ON ${tbl};`);
        await pool.query(`DROP POLICY IF EXISTS "API server can insert ${tbl}" ON ${tbl};`);
      } catch { /* table may not exist */ }
      // Revoke PostgREST roles where they exist (Supabase only).
      // Wrapped separately so plain Postgres (Render/local) without the
      // anon/authenticated roles does not fail the init pass.
      try {
        await pool.query(`REVOKE ALL ON TABLE ${tbl} FROM anon, authenticated;`);
      } catch { /* roles may not exist outside Supabase */ }
    }
    console.log('RLS enabled on all public tables');

  } catch (error) {
    console.error('Database initialization error:', error);
    // Don't throw - let the server start even if init fails
    // Tables might already exist or be created by migrations
  }
}

// Fast connection check for serverless environments (Vercel) where the full
// schema pass would eat too much of the function execution budget.
export async function initDatabasePoolOnly() {
  await pool.query('SELECT 1');
}
