const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf-8');
// Normalize line endings to \n
client = client.replace(/\r\n/g, '\n');

// 1. Fix startHousekeepingTask
client = client.replace(
  /startHousekeepingTask\(taskId: string, staffId: string, staffName: string\)[^{]+{[^}]+return this\.acceptHousekeepingTask\(taskId, staffId, staffName\);\s*}/,
  `startHousekeepingTask(taskId: string, staffId?: string, staffName?: string): { success: boolean; task?: HousekeepingTaskRecord; error?: string } {
    const task = this.findHousekeepingTaskById(taskId);
    if (!task) return { success: false, error: "Task not found" };
    const now = new Date().toISOString();
    task.status = "in_progress";
    task.started_at = now;
    task.updated_at = now;
    this.save();
    return { success: true, task };
  }`
);

// 2. Fix completeHousekeepingTask:
client = client.replace(
  /task\.status = "completed";\s*task\.finished_at = now;\s*if \(photoUrl\) task\.photo_url = photoUrl;\s*if \(checklist\) task\.checklist = checklist;\s*task\.updated_at = now;\s*const room = this\.findRoomByNumber\(task\.room_number\);\s*if \(room && room\.status === "dirty"\) {\s*room\.status = "available";\s*room\.updated_at = now;\s*}\s*this\.save\(\);\s*return { success: true, task };/,
  `task.status = "done";
    task.finished_at = now;
    if (photoUrl) task.photo_url = photoUrl;
    if (checklist) task.checklist = checklist;
    task.updated_at = now;

    let roomAvailable = false;
    const room = this.findRoomByNumber(task.room_number);
    if (room && room.status === "dirty") {
      room.status = "available";
      room.updated_at = now;
      roomAvailable = true;
    }

    this.save();
    return { success: true, task, roomAvailable };`
);

// 3. Fix inspectHousekeepingTask:
client = client.replace(
  /task\.inspection_status = passed \? "approved" : "reclean_needed";\s*task\.inspection_notes = notes \|\| null;\s*task\.inspected_by = inspectorId;\s*task\.inspected_by_name = inspectorName;\s*task\.inspected_at = now;\s*task\.updated_at = now;\s*let roomAvailable = false;\s*if \(passed\) {/,
  `task.inspection_status = passed ? "approved" : "reclean_needed";
    task.inspection_notes = notes || null;
    task.inspected_by = inspectorId;
    task.inspected_by_name = inspectorName;
    task.inspected_at = now;
    task.updated_at = now;

    let roomAvailable = false;
    if (!passed) {
      task.status = "to_do";
      task.priority = "priority";
      const room = this.findRoomByNumber(task.room_number);
      if (room) {
        room.status = "dirty";
        room.updated_at = now;
      }
    } else {`
);

// 4. Fix getHousekeepingSummary:
client = client.replace(
  /getHousekeepingSummary\(\) {[\s\S]*?return { todo, inProgress, completed, dirtyRooms };\s*}/,
  `getHousekeepingSummary() {
    const tasks = this.getHousekeepingTasks();
    const rooms = this.getRooms();
    const todo = tasks.filter(t => t.status === "to_do" || t.status === "pending").length;
    const inProgress = tasks.filter(t => t.status === "in_progress").length;
    const completed = tasks.filter(t => t.status === "completed" || t.status === "done").length;
    const dirtyRooms = rooms.filter(r => r.status === "dirty").length;
    const priorityCheckoutCount = tasks.filter(t => t.status !== "done" && t.status !== "completed" && t.type === "checkout_clean" && (t.priority === "priority" || t.priority === "emergency" || t.priority === "urgent")).length;

    return {
      todo,
      inProgress,
      completed,
      dirtyRooms,
      dirtyRoomsCount: dirtyRooms,
      pendingTasksCount: todo,
      inProgressCount: inProgress,
      completedTodayCount: completed,
      priorityCheckoutCount
    };
  }`
);

fs.writeFileSync('apps/api/src/db/client.ts', client);
console.log('Successfully updated client.ts with regex!');
console.log('Check has dirtyRoomsCount:', client.includes('dirtyRoomsCount'));
