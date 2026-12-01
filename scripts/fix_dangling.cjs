const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const dangling = `  toggleStaffShift(userId: string, onDuty?: boolean): StaffShiftRecord {
    const shift = this.getStaffShift(userId);
    shift.on_duty = onDuty !== undefined ? onDuty : !shift.on_duty;
    shift.last_toggled_at = new Date().toISOString();
    this.save();
    return shift;
  }



    this.save();
    return true;
  }`;

const fixed = `  toggleStaffShift(userId: string, onDuty?: boolean): StaffShiftRecord {
    const shift = this.getStaffShift(userId);
    shift.on_duty = onDuty !== undefined ? onDuty : !shift.on_duty;
    shift.last_toggled_at = new Date().toISOString();
    this.save();
    return shift;
  }`;

if (content.includes(dangling)) {
  content = content.replace(dangling, fixed);
  fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
  console.log('Removed dangling code in client.ts');
} else {
  console.log('Dangling target not found exactly');
}
