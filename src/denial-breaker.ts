export interface DenialBreakerOptions {
	consecutiveLimit: number;
	windowLimit: number;
	windowSize: number;
}

export interface DenialBreakerTrip {
	tripped: true;
	consecutiveDenials: number;
	recentDenials: number;
	windowSize: number;
}

export type DenialBreakerResult = DenialBreakerTrip | { tripped: false };

export class DenialBreaker {
	private consecutiveDenials = 0;
	private readonly recentDenials: boolean[] = [];

	constructor(
		private readonly options: DenialBreakerOptions = DEFAULT_DENIAL_BREAKER_OPTIONS,
	) {}

	recordAllowed(): void {
		this.consecutiveDenials = 0;
		this.record(false);
	}

	recordDenied(): DenialBreakerResult {
		this.consecutiveDenials += 1;
		this.record(true);
		const recentDenials = this.recentDenials.filter(Boolean).length;
		if (
			this.consecutiveDenials >= this.options.consecutiveLimit ||
			recentDenials >= this.options.windowLimit
		) {
			return {
				tripped: true,
				consecutiveDenials: this.consecutiveDenials,
				recentDenials,
				windowSize: this.options.windowSize,
			};
		}
		return { tripped: false };
	}

	private record(denied: boolean): void {
		this.recentDenials.push(denied);
		while (this.recentDenials.length > this.options.windowSize) {
			this.recentDenials.shift();
		}
	}
}

export const DEFAULT_DENIAL_BREAKER_OPTIONS: DenialBreakerOptions = {
	consecutiveLimit: 3,
	windowLimit: 10,
	windowSize: 50,
};
