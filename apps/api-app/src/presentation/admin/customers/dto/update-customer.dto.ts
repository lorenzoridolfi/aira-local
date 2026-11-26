import { z } from 'zod';

const AddressSchema = z.object({
  cep: z.string().optional(),
  street: z.string().optional(),
  number: z.string().optional(),
  complement: z.string().optional(),
  district: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
}).optional().nullable();

export const UpdateCustomerSchema = z.object({
  name: z.string().min(1, 'Nome obrigatório').optional(),
  legalName: z.string().nullable().optional(),
  tradeName: z.string().nullable().optional(),
  cnpj: z.string().nullable().optional(),
  contactEmail: z.string().email('E-mail inválido').nullable().optional(),
  phone: z.string().nullable().optional(),
  website: z.string().nullable().optional(),
  address: AddressSchema,
});
