/** Lingyuan footer — structure from BeCause Auth Footer, brand swapped. */
export function LoginFooter() {
	const year = new Date().getFullYear();
	return (
		<footer className="flex flex-col items-center gap-2 px-6 pb-8 pt-2 text-center">
			<div className="flex items-center gap-2">
				<img
					src="/brand/brand-symbol.png"
					alt=""
					className="size-5 object-contain"
				/>
				<span className="text-sm text-zinc-400">领元 GoodeepAgent</span>
			</div>
			<p className="text-xs text-emerald-500/80">
				Copyright © {year} 领元 GoodeepAgent
			</p>
		</footer>
	);
}
