import type { NextFunction, Request, Response } from "express";
import { DepartmentModel } from "../models/department.model.js";
import { EmployeeModel } from "../models/employee.model.js";
import { ApiError } from "../utils/api-error.js";

export async function listDepartments(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const [departments, counts] = await Promise.all([
      DepartmentModel.find().populate("headEmployeeId", "fullName employeeCode").sort({ name: 1 }).lean(),
      EmployeeModel.aggregate([
        { $match: { employmentStatus: { $in: ["ACTIVE", "PROBATION", "ON_LEAVE"] } } },
        { $group: { _id: "$departmentId", count: { $sum: 1 } } },
      ]),
    ]);

    const countMap = new Map<string, number>();
    for (const row of counts) {
      countMap.set(String(row._id), row.count);
    }

    const enriched = departments.map((dept) => ({
      ...dept,
      employeeCount: countMap.get(String(dept._id)) ?? 0,
    }));

    res.json({ success: true, data: enriched });
  } catch (error) {
    next(error);
  }
}

export async function createDepartment(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const department = await DepartmentModel.create(req.body);
    res.status(201).json({ success: true, data: department });
  } catch (error) {
    next(error);
  }
}

export async function updateDepartment(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const department = await DepartmentModel.findByIdAndUpdate(
      req.params.id,
      { $set: req.body },
      { new: true, runValidators: true }
    );
    if (!department) {
      throw ApiError.notFound("Department not found");
    }
    res.json({ success: true, data: department });
  } catch (error) {
    next(error);
  }
}

export async function deleteDepartment(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const assignedCount = await EmployeeModel.countDocuments({
      departmentId: req.params.id,
    });
    if (assignedCount > 0) {
      throw ApiError.conflict(
        "Cannot delete department while employees are assigned to it"
      );
    }
    const deleted = await DepartmentModel.findByIdAndDelete(req.params.id);
    if (!deleted) {
      throw ApiError.notFound("Department not found");
    }
    res.json({ success: true, message: "Department deleted" });
  } catch (error) {
    next(error);
  }
}
