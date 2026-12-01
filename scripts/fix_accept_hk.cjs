const fs = require('fs');
let c = fs.readFileSync('apps/api/src/db/client.ts', 'utf-8');
c = c.replace(
  'if (!task) return { success: false, error: "Task not found" };',
  'if (!task) return { success: false, error: "Task not found" };\n    if (task.accepted_by || task.status !== "to_do") return { success: false, error: "Task was already claimed by another staff member" };'
);
fs.writeFileSync('apps/api/src/db/client.ts', c);
console.log('Fixed acceptHousekeepingTask');
