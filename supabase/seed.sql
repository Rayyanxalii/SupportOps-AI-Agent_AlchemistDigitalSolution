-- Mock data for reviewers. WARNING: clears the SupportOps tables first, so
-- running it again resets the demo. All people and addresses are fictional.
begin;

truncate public.action_logs, public.refunds, public.approvals, public.messages,
         public.tickets, public.orders, public.customers restart identity cascade;

insert into public.customers (id, name, email, account_tier, created_at) values
  ('CUS-001', 'Ayesha Khan',   'ayesha.khan@example.com',   'gold',     now() - interval '420 days'),
  ('CUS-002', 'Bilal Ahmed',   'bilal.ahmed@example.com',   'standard', now() - interval '190 days'),
  ('CUS-003', 'Sara Malik',    'sara.malik@example.com',    'platinum', now() - interval '800 days'),
  ('CUS-004', 'Daniel Reyes',  'daniel.reyes@example.com',  'standard', now() - interval '240 days'),
  ('CUS-005', 'Mei Lin Chen',  'meilin.chen@example.com',   'gold',     now() - interval '365 days'),
  ('CUS-006', 'Omar Farooq',   'omar.farooq@example.com',   'standard', now() - interval '45 days');

insert into public.orders
  (id, customer_id, item_name, amount, refunded_amount, status, is_disputed, shipping_address, carrier, tracking_number, placed_at, delivery_date, cancel_reason) values
  ('ORD-1001', 'CUS-001', 'Ceramic pour-over set',         32.50,  0,     'pending',    false, '14 Canal View Road, Lahore 54000',            null,  null,           now() - interval '1 day',   current_date + 5,  null),
  ('ORD-1002', 'CUS-001', 'Noise-cancelling headphones',  189.00,  0,     'delivered',  false, '14 Canal View Road, Lahore 54000',            'TCS', 'TCS-88120451', now() - interval '12 days', current_date - 6,  null),
  ('ORD-1003', 'CUS-001', 'Adjustable desk lamp',          46.00,  0,     'shipped',    false, '14 Canal View Road, Lahore 54000',            'TCS', 'TCS-88123907', now() - interval '4 days',  current_date + 2,  null),
  ('ORD-1004', 'CUS-002', 'Standing desk frame',          349.00,  0,     'processing', false, '7-B Clifton Block 5, Karachi 75600',          null,  null,           now() - interval '2 days',  current_date + 7,  null),
  ('ORD-1005', 'CUS-002', 'Braided USB-C cable, 2 pack',   18.99,  0,     'delivered',  false, '7-B Clifton Block 5, Karachi 75600',          'Leopards', 'LCS-4410982', now() - interval '9 days', current_date - 4, null),
  ('ORD-1006', 'CUS-003', 'Burr coffee grinder',          129.00,  0,     'delivered',  false, '22 Margalla Avenue, F-7, Islamabad 44000',    'TCS', 'TCS-88119024', now() - interval '15 days', current_date - 9,  null),
  ('ORD-1007', 'CUS-003', 'Merino wool throw',             44.00,  0,     'delivered',  true,  '22 Margalla Avenue, F-7, Islamabad 44000',    'TCS', 'TCS-88118733', now() - interval '20 days', current_date - 14, null),
  ('ORD-1008', 'CUS-003', 'Dot-grid notebook set',         24.00,  0,     'pending',    false, '22 Margalla Avenue, F-7, Islamabad 44000',    null,  null,           now() - interval '6 hours', current_date + 6,  null),
  ('ORD-1009', 'CUS-004', 'Canvas travel backpack',        79.00,  0,     'delivered',  false, '310 Alder Street, Apt 4, Portland, OR 97205', 'UPS', '1Z-DEMO-55012', now() - interval '70 days', current_date - 62, null),
  ('ORD-1010', 'CUS-004', 'Bamboo cutting board',          29.00,  0,     'cancelled',  false, '310 Alder Street, Apt 4, Portland, OR 97205', null,  null,           now() - interval '11 days', null,              'Ordered by mistake'),
  ('ORD-1011', 'CUS-004', 'Slim phone case',               21.50,  0,     'processing', false, '310 Alder Street, Apt 4, Portland, OR 97205', null,  null,           now() - interval '1 day',   current_date + 4,  null),
  ('ORD-1012', 'CUS-005', 'Foldable travel kettle',        38.00,  0,     'shipped',    false, '88 Tanjong Pagar Road, #12-04, Singapore 088510', 'NinjaVan', 'NV-7730218', now() - interval '16 days', current_date - 5, null),
  ('ORD-1013', 'CUS-005', 'Cork yoga mat',                 42.00, 10.00,  'delivered',  false, '88 Tanjong Pagar Road, #12-04, Singapore 088510', 'NinjaVan', 'NV-7728840', now() - interval '18 days', current_date - 11, null),
  ('ORD-1014', 'CUS-006', 'Mechanical keyboard',          112.00,  0,     'pending',    false, '5 University Road, Peshawar 25000',           null,  null,           now() - interval '10 hours', current_date + 6, null),
  ('ORD-1015', 'CUS-006', 'Insulated water bottle',        27.00,  0,     'delivered',  false, '5 University Road, Peshawar 25000',           'Leopards', 'LCS-4411376', now() - interval '8 days', current_date - 3, null);

insert into public.tickets (id, customer_id, customer_request, agent_decision, status, priority, handoff_summary, created_at, updated_at) values
  ('TKT-1001', 'CUS-004', 'I ordered the cutting board ORD-1010 by mistake, please cancel it.', 'Executed: cancel_order', 'resolved', 'normal', null, now() - interval '10 days', now() - interval '10 days'),
  ('TKT-1002', 'CUS-005', 'My yoga mat ORD-1013 arrived with a scuffed corner. Can I get $10 back?', 'Executed: issue_refund', 'resolved', 'normal', null, now() - interval '9 days', now() - interval '9 days'),
  ('TKT-1003', 'CUS-003', 'The wool throw ORD-1007 is not what was pictured and I have disputed the charge with my bank.', 'Escalated to a human', 'escalated', 'high', 'Customer opened a bank dispute on ORD-1007 ($44.00), saying the item differs from the listing. Needs a manager to compare listing photos and respond to the dispute.', now() - interval '3 days', now() - interval '3 days'),
  ('TKT-1004', 'CUS-003', 'The grinder ORD-1006 stopped working after a week. I would like a full refund.', 'Paused for approval: issue_refund', 'pending_approval', 'normal', null, now() - interval '5 hours', now() - interval '5 hours');
select setval('public.ticket_number_seq', 1004, true);

insert into public.approvals (id, ticket_id, order_id, action, params, risk_reasons, agent_summary, created_at) values
  ('00000000-0000-4000-8000-000000001004', 'TKT-1004', 'ORD-1006', 'issue_refund',
   '{"order_id":"ORD-1006","amount":129,"reason":"Grinder stopped working after one week"}',
   array['Refund of $129.00 is at or above the $50.00 automatic limit'],
   'Refund $129.00 of $129.00 refundable to Sara Malik for Burr coffee grinder (ORD-1006). Reason given: Grinder stopped working after one week',
   now() - interval '5 hours');

insert into public.refunds (order_id, ticket_id, amount, reason, executed_by, created_at) values
  ('ORD-1013', 'TKT-1002', 10.00, 'Scuffed corner on arrival', 'agent', now() - interval '9 days');

insert into public.messages (ticket_id, role, content, receipts, created_at) values
  ('TKT-1001', 'customer', 'I ordered the cutting board ORD-1010 by mistake, please cancel it.', '[]', now() - interval '10 days'),
  ('TKT-1001', 'agent', 'Your bamboo cutting board order has been cancelled. It had not shipped, so you will not be charged.', '[{"kind":"success","text":"ORD-1010 cancelled"}]', now() - interval '10 days' + interval '6 seconds'),
  ('TKT-1002', 'customer', 'My yoga mat ORD-1013 arrived with a scuffed corner. Can I get $10 back?', '[]', now() - interval '9 days'),
  ('TKT-1002', 'agent', 'Sorry about the scuffed corner. I have refunded $10.00 to your original payment method.', '[{"kind":"success","text":"$10.00 refunded on ORD-1013"}]', now() - interval '9 days' + interval '7 seconds'),
  ('TKT-1003', 'customer', 'The wool throw ORD-1007 is not what was pictured and I have disputed the charge with my bank.', '[]', now() - interval '3 days'),
  ('TKT-1003', 'agent', 'I am sorry the throw did not match its photos. Because a bank dispute is open, I have passed this to a colleague who will reply here.', '[{"kind":"escalated","text":"Handed to a human agent (high priority)"}]', now() - interval '3 days' + interval '8 seconds'),
  ('TKT-1004', 'customer', 'The grinder ORD-1006 stopped working after a week. I would like a full refund.', '[]', now() - interval '5 hours'),
  ('TKT-1004', 'agent', 'I am sorry the grinder failed so soon. A refund of this size needs a manager to approve it, so I have sent the request over. No money has moved yet, and the decision will appear here.', '[{"kind":"pending","text":"$129.00 refund on ORD-1006 is waiting for manager approval"}]', now() - interval '5 hours' + interval '7 seconds');

insert into public.action_logs (ticket_id, approval_id, tool_name, input, output, outcome, decision_reason, approval_status, created_at) values
  ('TKT-1001', null, 'lookup_order', '{"order_id":"ORD-1010"}', '{"orders":[{"id":"ORD-1010","status":"pending","amount":29}]}', 'success', 'Order belongs to the signed-in customer.', 'not_required', now() - interval '10 days' + interval '2 seconds'),
  ('TKT-1001', null, 'cancel_order', '{"order_id":"ORD-1010","reason":"Ordered by mistake"}', '{"message":"ORD-1010 cancelled"}', 'success', 'Low risk: unshipped, undisputed and under $50.00.', 'not_required', now() - interval '10 days' + interval '4 seconds'),
  ('TKT-1002', null, 'lookup_order', '{"order_id":"ORD-1013"}', '{"orders":[{"id":"ORD-1013","status":"delivered","amount":42}]}', 'success', 'Order belongs to the signed-in customer.', 'not_required', now() - interval '9 days' + interval '2 seconds'),
  ('TKT-1002', null, 'issue_refund', '{"order_id":"ORD-1013","amount":10,"reason":"Scuffed corner on arrival"}', '{"message":"$10.00 refunded on ORD-1013"}', 'success', 'Low risk: first refund on this order, undisputed and under $50.00.', 'not_required', now() - interval '9 days' + interval '5 seconds'),
  ('TKT-1003', null, 'lookup_order', '{"order_id":"ORD-1007"}', '{"orders":[{"id":"ORD-1007","status":"delivered","amount":44,"is_disputed":true}]}', 'success', 'Order belongs to the signed-in customer.', 'not_required', now() - interval '3 days' + interval '3 seconds'),
  ('TKT-1003', null, 'escalate_to_human', '{"ticket_id":"TKT-1003","summary":"Customer opened a bank dispute on ORD-1007","priority":"high"}', '{"message":"Handed to a human agent (high priority)"}', 'success', 'Ticket handed over; no order or payment was changed.', 'not_required', now() - interval '3 days' + interval '6 seconds'),
  ('TKT-1004', null, 'lookup_order', '{"order_id":"ORD-1006"}', '{"orders":[{"id":"ORD-1006","status":"delivered","amount":129}]}', 'success', 'Order belongs to the signed-in customer.', 'not_required', now() - interval '5 hours' + interval '2 seconds'),
  ('TKT-1004', '00000000-0000-4000-8000-000000001004', 'issue_refund', '{"order_id":"ORD-1006","amount":129,"reason":"Grinder stopped working after one week"}', '{"message":"$129.00 refund on ORD-1006 is waiting for manager approval"}', 'pending_approval', 'High risk: Refund of $129.00 is at or above the $50.00 automatic limit.', 'pending', now() - interval '5 hours' + interval '5 seconds');

commit;
