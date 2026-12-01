const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf-8');

// 1. Fix startHousekeepingTask
client = client.replace(
  `  startHousekeepingTask(taskId: string, staffId: string, staffName: string): { success: boolean; task?: HousekeepingTaskRecord; error?: string } {
    return this.acceptHousekeepingTask(taskId, staffId, staffName);
  }`,
  `  startHousekeepingTask(taskId: string, staffId?: string, staffName?: string): { success: boolean; task?: HousekeepingTaskRecord; error?: string } {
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

// 2. Fix completeHousekeepingTask (set status = "done" and return roomAvailable)
client = client.replace(
  `    task.status = "completed";
    task.finished_at = now;
    if (photoUrl) task.photo_url = photoUrl;
    if (checklist) task.checklist = checklist;
    task.updated_at = now;

    const room = this.findRoomByNumber(task.room_number);
    if (room && room.status === "dirty") {
      room.status = "available";
      room.updated_at = now;
    }

    this.save();
    return { success: true, task };`,
  `    task.status = "done";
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

// 3. Fix inspectHousekeepingTask (when passed = false, reclean_needed, status = "to_do", priority = "priority")
client = client.replace(
  `    task.inspection_status = passed ? "approved" : "reclean_needed";
    task.inspection_notes = notes || null;
    task.inspected_by = inspectorId;
    task.inspected_by_name = inspectorName;
    task.inspected_at = now;
    task.updated_at = now;

    let roomAvailable = false;
    if (passed) {`,
  `    task.inspection_status = passed ? "approved" : "reclean_needed";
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

// 4. Fix getHousekeepingSummary
client = client.replace(
  `  getHousekeepingSummary() {
    const tasks = this.getHousekeepingTasks();
    const todo = tasks.filter(t => t.status === "to_do" || t.status === "pending").length;
    const inProgress = tasks.filter(t => t.status === "in_progress").length;
    const completed = tasks.filter(t => t.status === "completed" || t.status === "done").length;
    const dirtyRooms = this.getRooms().filter(r => r.status === "dirty").length;
    return { todo, inProgress, completed, dirtyRooms };
  }`,
  `  getHousekeepingSummary() {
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
console.log('Fixed housekeeping methods in client.ts');
