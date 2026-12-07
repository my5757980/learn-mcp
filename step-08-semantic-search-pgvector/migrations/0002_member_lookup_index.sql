-- One membership per person per company, and a fast path for the role lookup that /mcp runs on
-- every request: SELECT role FROM member WHERE userId = ? AND organizationId = ?
-- (specs/step-04-auth/data-model.md, "Membership lookup"). Being unique, it also means a person
-- can never hold two rows, and so two roles, in one company.
CREATE UNIQUE INDEX IF NOT EXISTS "member_userId_organizationId_uidx" ON "member" ("userId", "organizationId");
