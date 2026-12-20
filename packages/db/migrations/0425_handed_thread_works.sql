-- ADR 0095 addendum (one subject, one thread): a thread's listing reads every work handed into it.
CREATE INDEX "agent_works_handed_thread_id_channel_id_index" ON "agent_works" USING btree ("handed_thread_id","channel_id") WHERE "agent_works"."handed_thread_id" is not null;
