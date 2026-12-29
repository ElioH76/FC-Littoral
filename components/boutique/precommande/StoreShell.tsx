import Link from "next/link";

/** Structure commune des pages secondaires de la boutique. */
export function StoreShell({
  title,
  intro,
  back,
  children,
}: {
  title: string;
  intro?: string;
  back?: { href: string; label: string };
  children: React.ReactNode;
}) {
  return (
    <section className="container py-10 md:py-16">
      {back && (
        <Link
          href={back.href}
          className="mb-5 inline-block text-sm font-semibold text-bone-dim underline underline-offset-4 hover:text-gold-bright"
        >
          {back.label}
        </Link>
      )}
      <h1 className="text-3xl font-black text-bone md:text-5xl">{title}</h1>
      {intro && <p className="mt-4 max-w-2xl text-bone-dim md:text-lg">{intro}</p>}
      <div className="mt-8 md:mt-10">{children}</div>
    </section>
  );
}

export function StoreUnavailable() {
  return (
    <StoreShell
      title="Boutique indisponible"
      intro="La boutique du club n'est pas accessible pour le moment. Revenez dans quelques minutes."
    >
      <Link href="/" className="font-bold text-gold-bright underline underline-offset-4">
        Retour à l&apos;accueil
      </Link>
    </StoreShell>
  );
}
