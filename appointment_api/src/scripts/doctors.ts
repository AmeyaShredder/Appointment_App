/**
 * Doctor approval, for whoever runs the deployment:
 *
 *   npm run doctors                      list doctors waiting for approval
 *   npm run doctors -- approve <email>   let a doctor publish slots
 */
import { loadConfig } from '../config.js';
import { connectDatabase, disconnectDatabase } from '../db.js';
import { createLogger } from '../logger.js';
import { DoctorModel, UserModel } from '../models/index.js';

const [command = 'list', email] = process.argv.slice(2);
const config = loadConfig();

try {
  await connectDatabase(
    { ...config, mongoAutoIndex: false },
    createLogger({ env: config.env, logLevel: 'error' }),
  );

  if (command === 'list') {
    const pending = await DoctorModel.find({ approved: false }).sort({ _id: 1 });
    const users = await UserModel.find({ _id: { $in: pending.map((doctor) => doctor.userId) } });
    const userById = new Map(users.map((user) => [user.id, user]));
    console.log(`${pending.length} doctor(s) waiting for approval`);
    for (const doctor of pending) {
      const user = userById.get(doctor.userId.toHexString());
      console.log(
        `  ${user?.email}  ${user?.name}, ${doctor.specialization}, ${doctor.experienceYears} years`,
      );
    }
  } else if (command === 'approve' && email) {
    const user = await UserModel.findOne({ email: email.trim().toLowerCase(), role: 'DOCTOR' });
    if (!user) throw new Error(`No doctor account with the email ${email}`);
    await DoctorModel.updateOne({ userId: user._id }, { $set: { approved: true } });
    console.log(`Approved ${user.name} (${user.email})`);
  } else {
    throw new Error('Usage: npm run doctors [-- approve <email>]');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
