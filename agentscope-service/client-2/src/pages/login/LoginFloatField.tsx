import { cn } from '@/lib/utils';

/** Floating-label field styled like BeCause LoginForm (peer + green focus). */
export function LoginFloatField({
	id,
	label,
	type = 'text',
	value,
	onChange,
	autoComplete,
	required,
}: {
	id: string;
	label: string;
	type?: string;
	value: string;
	onChange: (value: string) => void;
	autoComplete?: string;
	required?: boolean;
}) {
	return (
		<div className="relative">
			<input
				id={id}
				type={type}
				value={value}
				onChange={(e) => onChange(e.target.value)}
				autoComplete={autoComplete}
				required={required}
				placeholder=" "
				className={cn(
					'peer h-12 w-full rounded-2xl border border-zinc-700 bg-zinc-950 px-3.5 pb-2.5 pt-3.5 text-sm text-white',
					'transition-colors duration-200 outline-none',
					'placeholder:text-transparent',
					'focus:border-emerald-500 focus:outline-none',
				)}
			/>
			<label
				htmlFor={id}
				className={cn(
					'pointer-events-none absolute start-3 top-1.5 z-10 origin-[0] -translate-y-4 scale-75 transform',
					'bg-black px-2 text-sm text-zinc-400 duration-200',
					'peer-placeholder-shown:top-1/2 peer-placeholder-shown:-translate-y-1/2 peer-placeholder-shown:scale-100',
					'peer-focus:top-1.5 peer-focus:-translate-y-4 peer-focus:scale-75 peer-focus:px-2 peer-focus:text-emerald-500',
				)}
			>
				{label}
			</label>
		</div>
	);
}
