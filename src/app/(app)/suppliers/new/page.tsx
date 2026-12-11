import Link from "next/link";
import { SupplierForm } from "@/components/SupplierForm";
import { saveSupplier } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewSupplierPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <>
      <div className="pagehead">
        <h1>New supplier</h1>
        <Link className="btn" href="/suppliers">Cancel</Link>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="card narrow"><SupplierForm action={saveSupplier} submitLabel="Create supplier" /></div>
    </>
  );
}
