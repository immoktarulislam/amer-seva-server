import type { IEmployee } from "../models/employee.model.js";
import type { UserRole } from "../models/user.model.js";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  employeeId?: string;
  isActive: boolean;
  image?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      employee?: IEmployee | null;
    }
  }
}
