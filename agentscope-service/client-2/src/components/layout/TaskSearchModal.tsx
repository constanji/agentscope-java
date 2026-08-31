import { CloseOutlined, SearchOutlined } from '@ant-design/icons';
import { Button, Input, Modal, type InputRef } from 'antd';
import { format } from 'date-fns';
import { Folder } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import type { JavaSessionItem } from '@/domain/java';
import { useTranslation } from '@/i18n/useI18n';
import { cn } from '@/lib/utils';

export function TaskSearchModal({
	open,
	sessions,
	onClose,
	onSelect,
}: {
	open: boolean;
	sessions: JavaSessionItem[];
	onClose: () => void;
	onSelect: (session: JavaSessionItem) => void;
}) {
	const { t } = useTranslation();
	const [query, setQuery] = useState('');
	const [activeIndex, setActiveIndex] = useState(0);
	const inputRef = useRef<InputRef>(null);

	const results = useMemo(() => {
		const q = query.trim().toLowerCase();
		const list = q
			? sessions.filter((item) =>
					(item.title || t('chat.session.untitled')).toLowerCase().includes(q),
				)
			: sessions;
		return list.slice(0, 20);
	}, [query, sessions, t]);

	useEffect(() => {
		if (!open) return;
		setQuery('');
		setActiveIndex(0);
	}, [open]);

	useEffect(() => {
		setActiveIndex(0);
	}, [query]);

	const pick = (item: JavaSessionItem) => {
		onSelect(item);
		onClose();
	};

	return (
		<Modal
			open={open}
			onCancel={onClose}
			footer={null}
			closable={false}
			centered
			width={520}
			destroyOnHidden
			afterOpenChange={(visible) => {
				if (visible) inputRef.current?.focus();
			}}
			styles={{
				container: { borderRadius: 12, overflow: 'hidden' },
				body: { padding: 16 },
				mask: { backdropFilter: 'blur(6px)' },
			}}
		>
			<div className="flex items-center gap-2">
				<Input
					ref={inputRef}
					size="large"
					allowClear
					prefix={<SearchOutlined className="text-muted-foreground" />}
					placeholder={t('chat.session.searchPlaceholder')}
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === 'ArrowDown') {
							event.preventDefault();
							setActiveIndex((index) =>
								Math.min(index + 1, Math.max(results.length - 1, 0)),
							);
						} else if (event.key === 'ArrowUp') {
							event.preventDefault();
							setActiveIndex((index) => Math.max(index - 1, 0));
						} else if (event.key === 'Enter' && results[activeIndex]) {
							event.preventDefault();
							pick(results[activeIndex]!);
						}
					}}
				/>
				<Button
					type="text"
					icon={<CloseOutlined />}
					onClick={onClose}
					aria-label={t('common.close')}
				/>
			</div>
			<div className="mt-4">
				<p className="mb-2 px-1 text-xs text-muted-foreground">{t('chat.session.recent')}</p>
				<div className="max-h-[min(52vh,420px)] overflow-y-auto">
					{results.length === 0 ? (
						<p className="px-3 py-8 text-center text-sm text-muted-foreground">
							{sessions.length === 0
								? t('chat.session.empty')
								: t('chat.session.noResults')}
						</p>
					) : (
						results.map((item, index) => {
							const name = item.title || t('chat.session.untitled');
							return (
								<button
									key={item.session.id}
									type="button"
									onMouseEnter={() => setActiveIndex(index)}
									onClick={() => pick(item)}
									className={cn(
										'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors',
										index === activeIndex ? 'bg-muted' : 'hover:bg-muted/70',
									)}
								>
									<span className="min-w-0 truncate">{name}</span>
									<span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
										<Folder className="size-3.5" />
										{format(new Date(item.updatedAt), 'yyyy-MM-dd-HH-mm-ss')}
									</span>
								</button>
							);
						})
					)}
				</div>
			</div>
		</Modal>
	);
}
