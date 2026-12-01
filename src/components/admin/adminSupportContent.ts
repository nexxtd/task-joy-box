// Support playbook content shown beside an open ticket: written guides for
// staff and ready-to-send reply templates.

export const GUIDE_CATS: { id: string; label: string; guides: { id: string; title: string; sections: { heading: string; body: string }[] }[] }[] = [
  {
    id: 'handling-tickets', label: 'Handling Tickets',
    guides: [
      { id: 'ht-overview', title: 'Overview', sections: [
        { heading: 'First principles', body: 'When a user submits a ticket, respond within 24 hours. Always acknowledge their issue first before diving into troubleshooting.\n\nKey principles:\n- Be empathetic and professional\n- Ask clarifying questions early\n- Set clear expectations about resolution time\n- Document everything in the ticket\n- Never blame the user or assume prior knowledge' },
        { heading: 'Ticket lifecycle', body: 'Every ticket moves through the same pipeline: Received â†’ Acknowledged â†’ Investigated â†’ Resolved â†’ Closed.\n\nAn acknowledgement is a simple human message ("We received your report and we are looking into it"). An investigation is a status update, even if nothing is fixed yet. Never close a ticket without the user confirming the fix worked - unless they stop replying for 7 days.\n\nKeep the ticket status updated in real time. It is the user\'s only window into your work.' },
      ]},
      { id: 'ht-response-time', title: 'Response Time', sections: [
        { heading: 'Targets', body: 'Target response times:\n\nâ€¢ Urgent (app down): 2 hours\nâ€¢ High (feature broken): 4 hours\nâ€¢ Medium (workaround exists): 24 hours\nâ€¢ Low (enhancement): 48 hours\n\nAlways update the ticket status if you need more time. Users appreciate transparency.' },
        { heading: 'Managing delays', body: 'If a reply will exceed the target, send a short holding message: "I am still on this - here is what I have done so far, and when you will hear from me next."\n\nBatch small updates when possible, but never go silent on a ticket that is being actively worked. Silence is what converts a support request into a complaint.' },
      ]},
      { id: 'ht-escalation', title: 'Escalation Process', sections: [
        { heading: 'When to escalate', body: 'Escalate to engineering when:\n\n1. You cannot reproduce the issue\n2. The bug is in core functionality\n3. Data loss is involved\n4. A security vulnerability is reported\n\nInclude the ticket ID, steps to reproduce, your findings so far, and the affected account.' },
        { heading: 'Escalation workflow', body: '1. Tag the ticket as in_progress and note the escalation in a message to the user ("our team is taking a closer look").\n2. Inform the on-call engineer with a short summary.\n3. Check back after 24 hours - escalation only works if someone follows up.\n4. When engineering responds, relay findings to the user in plain language, never in internal jargon.' },
      ]},
      { id: 'ht-priorities', title: 'Ticket Priorities', sections: [
        { heading: 'Priority levels', body: 'Priority levels:\n\nðŸ”´ Urgent: App unusable, data loss, security issue, payments broken\nðŸŸ  High: Key feature broken, no workaround\nðŸŸ¡ Medium: Feature impaired but workaround exists\nðŸŸ¢ Low: Enhancement, cosmetic issue, question\n\nAlways match the user\'s perceived severity with the appropriate priority. Dismissing a user\'s sense of urgency is the fastest way to earn a bad review.' },
        { heading: 'Prioritizing workload', body: 'Work in this order: security issues first, then data loss, then payment/billing, then functional breakage, then everything else.\n\nIf several high-priority tickets arrive at once, tell lower-priority requesters you are working through a queue. Two messages cost nothing; radio silence costs a customer.' },
      ]},
    ],
  },
  {
    id: 'bug-reports', label: 'Bug Reports',
    guides: [
      { id: 'br-triage', title: 'Triage Steps', sections: [
        { heading: 'Triage workflow', body: 'Bug report triage steps:\n\n1. Read the full ticket carefully\n2. Check if it is a known issue (search bug tracker)\n3. Try to reproduce the bug yourself\n4. Note browser, OS, and device info\n5. Assign priority level\n6. Tag the relevant team\n\nDo all of this before replying, so the first reply is meaningful.' },
        { heading: 'Known issues', body: 'If the bug is already tracked: acknowledge the duplicate politely and link the resolution progress ("we are rolling out a fix this week").\n\nNever mark a duplicate as "already reported" without showing the user you care - they took time to write it up.' },
      ]},
      { id: 'br-reproduce', title: 'Reproducing Issues', sections: [
        { heading: 'Reproduction steps', body: 'To reproduce a bug:\n\n1. Ask for specific steps if not provided\n2. Test on the same browser/OS if possible\n3. Check if it happens with different accounts\n4. Try clearing cache/cookies\n5. Test in incognito mode\n6. Document exact steps that trigger the bug\n\nSave a copy of the console errors if you can see them.' },
        { heading: 'When you cannot reproduce', body: 'Ask for: a screen recording, the exact error text, and what changed before the bug started.\n\nSet expectations: "we could not reproduce it yet, but we are digging. Could you send a quick video?" Most users are happy to help when asked kindly.' },
      ]},
      { id: 'br-communication', title: 'User Communication', sections: [
        { heading: 'Tone', body: 'When communicating about bugs:\n\nâ€¢ Thank the user for reporting\nâ€¢ Explain what you are doing to investigate\nâ€¢ Give a timeline if possible\nâ€¢ Do not promise a fix date unless confirmed\nâ€¢ Update them when there is progress\nâ€¢ Close with next steps\n\nUse plain words. Technical jargon means nothing to a user; consequences mean everything.' },
        { heading: 'Progress updates', body: 'Send a progress update at least every 2 days while a bug is under investigation, even if it is "no news yet".\n\nWhen fixed: tell them what was wrong, what you changed, and invite them to verify. Users who are told the fix and asked to confirm feel like collaborators, not customers.' },
      ]},
      { id: 'br-documentation', title: 'Documenting Bugs', sections: [
        { heading: 'What to record', body: 'Every confirmed bug deserves a small entry: repro steps, environment, first affected version, impact, and who is assigned.\n\nThis turns support knowledge into a company asset. Future tickets matching the entry are resolved in minutes, not days.' },
        { heading: 'Reusing knowledge', body: 'Keep a "known issues" list visible to the whole support team. Before replying to a bug ticket, search it first.\n\nWhen a workaround exists, standardize it so everyone recommends the same fix and the same wording.' },
      ]},
    ],
  },
  {
    id: 'account-issues', label: 'Account Issues',
    guides: [
      { id: 'ai-verification', title: 'Identity Verification', sections: [
        { heading: 'Verification checklist', body: 'Before making account changes:\n\n1. Verify user identity via the email on their account\n2. Ask for recent activity details you can check (last login, plan, recent transactions)\n3. Check account creation date\n4. Never share one user\'s data with another\n5. If in doubt, ask them to confirm from the account email\n\nNever accept screenshots of credit cards as proof of identity.' },
        { heading: 'Common requests', body: 'Email changes, password resets, plan switches and data exports all require verification.\n\nFor password resets, always use the in-app reset flow with a link - never set passwords manually unless the user cannot receive email.' },
      ]},
      { id: 'ai-subscription', title: 'Subscription Issues', sections: [
        { heading: 'Recurring scenarios', body: 'Common subscription issues:\n\nâ€¢ Cancelled but still charged â†’ Check the billing cycle and proration\nâ€¢ Cannot upgrade â†’ Clear cache, try another browser, check payment provider errors\nâ€¢ Missing features â†’ Verify tier after refresh\nâ€¢ Proration questions â†’ Explain billing logic\n\nAlways confirm what the user actually purchased before promising anything.' },
        { heading: 'Entitlement flows', body: 'When a user has paid but the app still shows Free: wait 60 seconds and refresh. If it persists, verify the payment status on the provider dashboard, then confirm the webhook was delivered.\n\nIf you manually grant a tier, immediately tell the user so they can verify it looks right.' },
      ]},
      { id: 'ai-billing', title: 'Billing Problems', sections: [
        { heading: 'Resolution path', body: 'Billing problem resolution:\n\n1. Check payment history on the provider dashboard\n2. Verify the charge amount and date\n3. Look for failed payment retries\n4. Check if coupons were applied\n5. Escalate to finance if needed\n\nAlways provide the transaction ID to the user so they can match it on their statement.' },
        { heading: 'Failed payments', body: 'Failed payments are not the user\'s fault to fix alone. Offer the direct update-card link and explain what failed (expired card, insufficient funds, provider block).\n\nIf a charge failed but the user believes they paid, verify both sides before giving any refund - banks often show pending charges for days.' },
      ]},
      { id: 'ai-data-request', title: 'Data & Privacy Requests', sections: [
        { heading: 'Legal requests', body: 'Data requests (GDPR/CCPA):\n\nâ€¢ Data export: process within 30 days\nâ€¢ Account deletion: confirm with the user first, and list what gets lost (boards, notes, history)\nâ€¢ Data correction: verify and update\nâ€¢ Portable export: provide a clear, documented format (JSON)\n\nLog all requests in the compliance tracker.' },
        { heading: 'Account deletion', body: 'Never delete on first message. Confirm: "This permanently removes all your data. Are you sure?"\n\nOffer the pause or downgrade alternative first - most "deletions" are actually users wanting to stop paying. If they confirm twice, delete fully and send a confirmation.' },
      ]},
      { id: 'ai-security', title: 'Security Incidents', sections: [
        { heading: 'First response', body: 'If a user reports suspicious activity (unknown logins, strange emails):\n\n1. Take it seriously - never dismiss\n2. Guide them to reset their password immediately\n3. Check login history for anomalies\n4. Review recent changes to their account\n5. Note the incident for review\n\nAdvise them to use a password manager and unique passwords.' },
        { heading: 'Handling reported vulnerabilities', body: 'Security reports go straight to engineering, always.\n\nThank the reporter, capture all details (endpoint, payload, screenshots), and never discuss the fix timeline publicly. For accepted reports, offer credit in the public acknowledgements - it encourages more good reports.' },
      ]},
    ],
  },
  {
    id: 'feature-requests', label: 'Feature Requests',
    guides: [
      { id: 'fr-evaluation', title: 'Evaluating Requests', sections: [
        { heading: 'Evaluation checklist', body: 'When evaluating feature requests:\n\n1. Check if it is already planned\n2. Assess the number of users who want it\n3. Consider implementation complexity\n4. Look at competitor offerings\n5. Tag the product team for review\n\nOne user asking loudly is not a trend; three users asking independently is.' },
        { heading: 'Answering users', body: 'Every feature request deserves a real answer: "Planned for Q3", "We are exploring this", or "Not on the roadmap - here is why".\n\nExplain the reasoning briefly and offer the closest alternative that exists today.' },
      ]},
      { id: 'fr-roadmap', title: 'Roadmap Communication', sections: [
        { heading: 'Safe communication', body: 'Communicating roadmap:\n\nâ€¢ Never share specific dates unless confirmed by product\nâ€¢ Mention if it is planned, exploring, or not planned\nâ€¢ Offer workarounds when available\nâ€¢ Thank them for the suggestion\nâ€¢ Add them to the update list if appropriate\n\nA roadmap that slips quietly is worse than not promising at all.' },
        { heading: 'Update list', body: 'Keep a short "voters" list per roadmap item. When an item ships, message the voters inviting them to try it.\n\nThis is the single highest-ROI support habit: users who requested a feature and see it ship feel ownership.' },
      ]},
      { id: 'fr-feedback', title: 'Collecting Feedback', sections: [
        { heading: 'Getting usable input', body: 'Collecting quality feedback:\n\nâ€¢ Ask "what problem does this solve?"\nâ€¢ Get specific use cases, not adjectives\nâ€¢ Understand their current workflow\nâ€¢ Check if it aligns with product vision\nâ€¢ Pass the raw feedback, not your summary, to product\n\n"Make it better" is noise. "I lose my place every time the list reorders" is a spec.' },
        { heading: 'Closing the loop', body: 'After a request is declined or deferred, tell the user within a week so they are not left hanging.\n\nFor deferred requests, note when it may be reconsidered. Transparency builds more trust than vague positivity.' },
      ]},
    ],
  },
  {
    id: 'refund-policy', label: 'Refund Policy',
    guides: [
      { id: 'rp-eligibility', title: 'Eligibility Criteria', sections: [
        { heading: 'Eligibility', body: 'Refund eligibility:\n\nâ€¢ Within 14 days of purchase: full refund\nâ€¢ Annual plan (first 30 days): full refund\nâ€¢ Annual plan (after 30 days): prorated\nâ€¢ Monthly plan: refund for the current month\nâ€¢ Violation of terms of service: no refund\n\nGrace exceptions (double charges, provider errors) always get refunded in full.' },
      ]},
      { id: 'rp-process', title: 'Processing Refunds', sections: [
        { heading: 'Steps', body: 'Processing a refund:\n\n1. Verify eligibility criteria\n2. Process via the payment provider dashboard\n3. Send a confirmation email with the amount and timing\n4. Update the ticket status\n5. Note the refund in the ticket\n6. Follow up in 3-5 business days if not visible on their statement\n\nBank processing can take up to 10 days - set expectations so users are not surprised.' },
      ]},
      { id: 'rp-disputes', title: 'Handling Disputes', sections: [
        { heading: 'De-escalation', body: 'Handling refund disputes:\n\nâ€¢ Listen to the user\'s concern fully first\nâ€¢ Review the case objectively against policy\nâ€¢ Offer alternatives (credit, downgrade, trial extension)\nâ€¢ Escalate to management if the user requests it\nâ€¢ Document the resolution\nâ€¢ Update policies if the case exposes a gap\n\nA refund costs money; a dispute costs money plus chargeback fees plus reputation. De-escalate early.' },
      ]},
    ],
  },
  {
    id: 'sla-metrics', label: 'SLA & Quality',
    guides: [
      { id: 'sm-targets', title: 'Team Targets', sections: [
        { heading: 'Core metrics', body: 'Track each week:\n\nâ€¢ First response time (target: under 24h, stretch 12h)\nâ€¢ Resolution time (target: under 4 days)\nâ€¢ Customer satisfaction per ticket\nâ€¢ Reopen rate (target: under 8%)\nâ€¢ Backlog of open tickets\n\nPick two to improve per sprint - teams that track everything improve nothing.' },
      ]},
      { id: 'sm-tracking', title: 'Tracking Issues', sections: [
        { heading: 'Tools', body: 'Mark every metric in this dashboard:\n\nâ€¢ Use ticket statuses as the source of truth\nâ€¢ Tag delays with a reason so patterns emerge (waiting on user, waiting on engineering)\nâ€¢ Review weekly, celebrate wins with the team\n\nIf a metric is red for two weeks straight, stop and fix the process, not the number.' },
      ]},
      { id: 'sm-improvement', title: 'Continuous Improvement', sections: [
        { heading: 'Rituals', body: 'Improve by ritual:\n\nâ€¢ Monthly: review the 5 most painful tickets\nâ€¢ Monthly: update template messages from what you learned\nâ€¢ Every quarter: re-check SLA targets against reality\nâ€¢ After every incident: one-paragraph postmortem\n\nQuality is compounding: fixing the root cause of one recurring ticket saves fifty future tickets.' },
      ]},
    ],
  },
];

export const AUTO_MSG_CATS: { id: string; label: string; messages: { id: string; title: string; when: string; purpose: string }[] }[] = [
  {
    id: 'acknowledgement', label: 'Acknowledgement',
    messages: [
      { id: 'ack-welcome', title: 'Welcome Message', when: 'The first ticket a new user ever opens', purpose: 'Greets the user, sets the response-time expectation, and lowers anxiety on their very first contact.' },
      { id: 'ack-received', title: 'Ticket Received', when: 'Any ticket, immediately after submission', purpose: 'Confirms the report arrived, names its type, and tells them when to expect a real answer.' },
      { id: 'ack-preferred-contact', title: 'Preferred Contact', when: 'The user mentions email problems or slow delivery', purpose: 'Asks how they would prefer to be reached and keeps the support channel open.' },
      { id: 'ack-followup', title: 'Follow Up', when: '48 hours after a suggestion or guide was sent', purpose: 'Checks whether the proposed solution worked, keeping the ticket warm instead of assuming.' },
    ],
  },
  {
    id: 'investigation', label: 'Investigation',
    messages: [
      { id: 'inv-more-info', title: 'Need More Info', when: 'The report lacks steps, screenshots or environment details', purpose: 'Requests exactly what is needed to reproduce, with concrete examples so the user knows the expected format.' },
      { id: 'inv-need-info-2', title: 'Second Info Request', when: 'No reply to the first request within 3 days', purpose: 'Politely nudges for the missing details, restating what is still needed without sounding annoyed.' },
      { id: 'inv-status', title: 'Status Update', when: '24 hours without new information while the case is active', purpose: 'Keeps the user informed that work continues, preventing "have I been forgotten?" feelings.' },
      { id: 'inv-status-delay', title: 'Delay Notice', when: 'Investigation will exceed its expected timeline', purpose: 'States the reason, the new expected time, and the concrete next checkpoint - transparency protects trust.' },
      { id: 'inv-escalated', title: 'Escalated', when: 'Issue has been handed to engineering', purpose: 'Tells the user the fix is in expert hands and refreshes the expectation of when to hear back.' },
    ],
  },
  {
    id: 'resolution', label: 'Resolution',
    messages: [
      { id: 'res-fixed', title: 'Issue Fixed', when: 'A fix is verified and deployed', purpose: 'Explains what was wrong, what the user needs to do to get the fix (refresh), and invites confirmation.' },
      { id: 'res-updated', title: 'Fix Incoming', when: 'Fix is in the next release, not yet live', purpose: 'Tells them when to expect the update and how they will be notified, avoiding "was this fixed?" tickets.' },
      { id: 'res-workaround', title: 'Workaround Provided', when: 'We can unblock the user but not fix yet', purpose: 'Delivers the unblocking steps clearly, with a clearly marked editable placeholder, plus the permanent-fix timeline.' },
      { id: 'res-bydesign', title: 'By Design', when: 'The behavior matches the intended product design', purpose: 'Explains the intended behavior, acknowledges the feedback, and logs it for future consideration.' },
    ],
  },
  {
    id: 'closing', label: 'Closing',
    messages: [
      { id: 'close-resolved', title: 'Mark as Resolved', when: 'User confirms the fix, or 3 days after a "fix incoming" message', purpose: 'Politely closes the ticket and makes reopening effortless if anything recurs.' },
      { id: 'close-no-reply', title: 'No Reply Close', when: '7 days with no user response on an unresolved case', purpose: 'Closes without blame, restates the last position, and invites a fresh ticket if they come back.' },
      { id: 'close-thank', title: 'Thank You', when: 'Sincere thanks from the user, or after a particularly positive outcome', purpose: 'Warm sign-off that ends interactions on a human note.' },
      { id: 'close-downgrade-offer', title: 'Downgrade Offer', when: 'User complains about price or plans to cancel', purpose: 'Offers the free or cheaper tier instead of losing the account entirely - saves the relationship.' },
      { id: 'close-survey', title: 'Closing Survey', when: 'Ticket resolved and closed', purpose: 'Asks for a 1-5 rating and optional feedback; the answer feeds satisfaction tracking.' },
    ],
  },
];

export const AUTO_MSG_TEMPLATES: Record<string, (v: { userName: string; ticketType: string }) => string> = {
  'ack-welcome': ({ userName }) => `Hi ${userName},\n\nWelcome to our support! We've received your ticket and our team is reviewing it now.\n\nWe typically respond within 24 hours. If your issue is urgent, please reply with "URGENT" and we'll prioritize your case.\n\nBest regards,\nSupport Team`,
  'ack-received': ({ userName, ticketType }) => `Hi ${userName},\n\nThank you for reaching out! We've received your ${ticketType} ticket and our team is reviewing it now.\n\nWe'll get back to you as soon as possible.\n\nBest regards,\nSupport Team`,
  'ack-preferred-contact': ({ userName }) => `Hi ${userName},\n\nThanks for your patience! While we work on this, could you let us know your preferred way to be contacted? You can keep replying here, or tell us an email address you check more often.\n\nBest regards,\nSupport Team`,
  'ack-followup': ({ userName }) => `Hi ${userName},\n\nJust checking in on your recent ticket. Have you been able to try the suggestions we provided?\n\nLet us know if you need any further assistance!\n\nBest regards,\nSupport Team`,
  'inv-more-info': ({ userName }) => `Hi ${userName},\n\nCould you please provide a bit more detail about the issue you're experiencing? Screenshots or steps to reproduce the problem would be very helpful.\n\nThank you!`,
  'inv-need-info-2': ({ userName }) => `Hi ${userName},\n\nJust a friendly reminder that we're still waiting for a bit more detail to solve your issue (a screenshot, the exact steps, or your device/browser).\n\nNo rush - we just want to make sure we fix the right thing for you!\n\nBest regards,\nSupport Team`,
  'inv-status': ({ userName }) => `Hi ${userName},\n\nWe wanted to give you a quick update on your ticket. Our team is actively investigating the issue and we'll have more information for you soon.\n\nThank you for your patience!`,
  'inv-status-delay': ({ userName }) => `Hi ${userName},\n\nQuick update: this issue is taking a little longer than expected because it touches a core part of the app and we want to fix it properly.\n\nWe'll come back to you by [date] with concrete news - even if it's just a progress note.\n\nBest regards,\nSupport Team`,
  'inv-escalated': ({ userName }) => `Hi ${userName},\n\nWe've identified the issue you reported and our engineering team is actively working on a fix. We'll keep you updated on the progress.\n\nThank you for your patience!`,
  'res-fixed': ({ userName }) => `Hi ${userName},\n\nGood news - this issue has been resolved in our latest update. Please refresh your browser and let us know if you're still experiencing any problems.\n\nBest regards,\nSupport Team`,
  'res-updated': ({ userName }) => `Hi ${userName},\n\nHeads up: the fix for your issue is already built and will roll out in our next release (expected [date]).\n\nYou'll get an in-app note when it's live - no need to check manually. If it's blocking you in the meantime, let us know and we'll find a temporary path.\n\nBest regards,\nSupport Team`,
  'res-workaround': ({ userName }) => `Hi ${userName},\n\nWe've found a temporary workaround for your issue:\n\n[Describe workaround here]\n\nOur engineering team is working on a permanent fix. We'll notify you once it's available.\n\nBest regards,\nSupport Team`,
  'res-bydesign': ({ userName }) => `Hi ${userName},\n\nThank you for your feedback! After reviewing your request, we found that this behavior is working as designed.\n\nHowever, we've logged your suggestion for future consideration. Thank you for helping us improve!\n\nBest regards,\nSupport Team`,
  'close-resolved': ({ userName }) => `Hi ${userName},\n\nSince this issue has been resolved, we're closing this ticket. If you experience any further problems, feel free to open a new ticket anytime.\n\nBest regards,\nSupport Team`,
  'close-no-reply': ({ userName }) => `Hi ${userName},\n\nSince we haven't heard back, we're closing this ticket. If you need further assistance, feel free to open a new ticket anytime.\n\nBest regards,\nSupport Team`,
  'close-thank': ({ userName }) => `Hi ${userName},\n\nThank you for using our support! We're glad we could help resolve your issue.\n\nIf you have any other questions, don't hesitate to reach out.\n\nBest regards,\nSupport Team`,
  'close-downgrade-offer': ({ userName }) => `Hi ${userName},\n\nWe're sorry to see you consider leaving! Before you cancel, we'd love to offer a downgrade to our free or lighter plan instead - you'd keep your data and can upgrade again anytime.\n\nIf you'd like that, just reply "downgrade" and we'll set it up for you right away.\n\nBest regards,\nSupport Team`,
  'close-survey': ({ userName }) => `Hi ${userName},\n\nWe've closed your ticket - thanks for sticking with us!\n\nMind sharing a quick rating of how we handled it (1-5)? Your answer directly helps us get better.\n\nBest regards,\nSupport Team`,
};
