import { AdminRole } from '@prisma/client';
import { z } from 'zod';

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .refine(
    (password) => /[A-Z]/.test(password),
    'Password must contain at least one uppercase letter'
  )
  .refine(
    (password) => /[a-z]/.test(password),
    'Password must contain at least one lowercase letter'
  )
  .refine(
    (password) => /[0-9]/.test(password),
    'Password must contain at least one number'
  );

export const registerSchema = z.object({
  username: z.string().min(3).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  password: passwordSchema,
  restaurantName: z.string().min(1).max(100).optional(),
  role: z.nativeEnum(AdminRole).optional(),
  restaurantId: z.string().optional()
});

// Creating an account from a dashboard. The same password rule as everywhere
// else: the body used to reach the service unchecked, so this path took any
// password at all. WHO may create WHAT is decided in auth.service.ts.
export const createUserSchema = z.object({
  username: z.string().trim().min(3).max(64).regex(/^[a-zA-Z0-9_-]+$/,
    'Username may contain only letters, numbers, _ and -'),
  password: passwordSchema,
  role: z.nativeEnum(AdminRole),
  restaurantId: z.string().trim().nullish().transform((id) => id || null),
});

export const loginSchema = z.object({
  username: z.string().min(3).max(64),
  password: z.string().min(1)
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1)
});

export const updateRoleSchema = z.object({
  role: z.nativeEnum(AdminRole)
});

// Chief Admin reassigns a staff user's restaurant affiliation. null = unassign.
export const updateRestaurantSchema = z.object({
  restaurantId: z.string().cuid().nullable()
});

export const updateCredentialsSchema = z
  .object({
    username: z
      .string()
      .min(3)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional(),
    password: passwordSchema.optional(),
  })
  .refine(
    (data) => data.username !== undefined || data.password !== undefined,
    { message: 'At least one of username or password must be provided' }
  );
