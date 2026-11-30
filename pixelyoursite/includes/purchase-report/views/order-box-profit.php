<?php
/**
 * The Profit section of the order box: Meta's net_revenue and, when something
 * was missing, what it needs.
 *
 * @package PixelYourSite
 *
 * @var array $profit PurchaseReportExtras::profit() value
 */

namespace PixelYourSite;

if ( ! defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly.
}
?>
<details class="pys-pr-section pys-pr-section--profit">
	<summary><?php esc_html_e( 'Profit', 'pys' ); ?><span class="pys-pr-hint"><?php echo esc_html( $profit['hint'] ); ?></span></summary>
	<div class="pys-pr-section__body">
		<table class="pys-pr-table">
			<thead>
				<tr>
					<th><?php esc_html_e( 'Event', 'pys' ); ?></th>
					<th><?php esc_html_e( 'Sent to', 'pys' ); ?></th>
					<th><abbr title="<?php esc_attr_e( 'Sent: net_revenue was added to the Purchase API event. Whether Meta accepted the event is only visible in Meta.', 'pys' ); ?>"><?php esc_html_e( 'Status', 'pys' ); ?></abbr></th>
				</tr>
			</thead>
			<tbody>
			<?php foreach ( $profit['rows'] as $row ) : ?>
				<tr>
					<td><?php echo esc_html( $row['event'] ); ?></td>
					<td><?php echo '' !== $row['sent_to'] ? esc_html( $row['sent_to'] ) : '&mdash;'; ?></td>
					<td>
						<?php if ( '' !== $row['label'] ) : ?>
							<span class="pys-pr-state pys-pr-state--<?php echo esc_attr( $row['state'] ); ?>">
								<?php if ( ! empty( $row['label_url'] ) ) : ?>
									<a href="<?php echo esc_url( $row['label_url'] ); ?>" target="_blank" rel="noopener noreferrer"><?php echo esc_html( $row['label'] ); ?></a>
								<?php else : ?>
									<?php echo esc_html( $row['label'] ); ?>
								<?php endif; ?>
							</span>
							<?php if ( '' !== $row['note'] ) : ?>
								<span class="pys-pr-muted">&middot; <?php echo esc_html( $row['note'] ); ?></span>
							<?php endif; ?>
						<?php endif; ?>
						<?php foreach ( $row['lines'] as $line ) : ?>
							<div>
								<?php echo esc_html( $line['platform'] ); ?>:
								<span class="pys-pr-state pys-pr-state--<?php echo esc_attr( $line['state'] ); ?>"><?php echo esc_html( $line['label'] ); ?></span>
								<?php if ( '' !== $line['note'] ) : ?>
									<span class="pys-pr-muted">&middot; <?php echo esc_html( $line['note'] ); ?></span>
								<?php endif; ?>
								<?php if ( '' !== $line['message'] ) : ?>
									<br><span class="pys-pr-muted">
										<?php
										/* translators: %s: the platform's own error message */
										echo esc_html( sprintf( __( 'Platform answer: "%s"', 'pys' ), $line['message'] ) );
										?>
									</span>
								<?php endif; ?>
							</div>
						<?php endforeach; ?>
						<?php if ( ! empty( $row['link'] ) ) : ?>
							<a class="pys-pr-action" href="<?php echo esc_url( $row['link']['url'] ); ?>"><?php echo esc_html( $row['link']['text'] ); ?></a>
						<?php endif; ?>
					</td>
				</tr>
			<?php endforeach; ?>
			</tbody>
		</table>

		<?php if ( ! empty( $profit['guide'] ) ) : ?>
			<div class="pys-pr-guide">
				<p><?php esc_html_e( 'Net revenue lets Meta optimise your ads for profit, not only for sales.', 'pys' ); ?></p>
				<p><strong><?php esc_html_e( 'Three things are needed. For this order:', 'pys' ); ?></strong></p>
				<table class="pys-pr-guide__steps">
					<tbody>
					<?php foreach ( $profit['guide'] as $step ) : ?>
						<tr>
							<td class="pys-pr-guide__title"><?php echo esc_html( $step['title'] ); ?></td>
							<td>
								<span class="pys-pr-state pys-pr-state--<?php echo esc_attr( $step['state'] ); ?>"><?php echo esc_html( $step['label'] ); ?></span><?php
								if ( '' !== $step['text'] ) {
									// The text holds links built by PurchaseReportExtras and nothing else.
									echo esc_html( $step['sep'] ) . wp_kses( $step['text'], PurchaseReportExtras::LINK_TAGS );
								}
								?>
							</td>
							<td class="pys-pr-guide__link">
								<?php if ( ! empty( $step['link'] ) ) : ?>
									<a href="<?php echo esc_url( $step['link']['url'] ); ?>"><?php echo esc_html( $step['link']['text'] ); ?></a>
								<?php endif; ?>
							</td>
						</tr>
					<?php endforeach; ?>
					</tbody>
				</table>
			</div>
		<?php endif; ?>
	</div>
</details>
