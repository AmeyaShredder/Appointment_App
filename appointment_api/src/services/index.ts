import type { Config } from '../config.js';
import { PasswordHasher } from '../lib/password.js';
import { TokenService } from '../lib/tokens.js';
import { AppointmentService } from './appointmentService.js';
import { AuthService } from './authService.js';
import { DoctorService } from './doctorService.js';
import { SlotService } from './slotService.js';

export interface Services {
  auth: AuthService;
  doctors: DoctorService;
  slots: SlotService;
  appointments: AppointmentService;
}

export function createServices(config: Config): Services {
  return {
    auth: new AuthService(
      new PasswordHasher(config.bcryptRounds),
      new TokenService(config.jwt),
      config.login,
      config.doctorApprovalRequired,
    ),
    doctors: new DoctorService(),
    slots: new SlotService(),
    appointments: new AppointmentService(),
  };
}
