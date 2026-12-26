// =============================================================================
// Vesting Integration Tests — Views
// =============================================================================

use anyhow::Result;

use super::helpers::*;

#[tokio::test]
async fn test_views_expose_expected_config_and_funded_status() -> Result<()> {
    let worker = create_sandbox().await?;
    let owner = worker.dev_create_account().await?;
    let beneficiary = worker.dev_create_account().await?;
    let ft = deploy_mock_ft(&worker, &owner).await?;

    let now_ns = now_nanos(&worker).await?;
    let start_at_ns = now_ns;
    let cliff_at_ns = now_ns + 3_000_000_000;
    let end_at_ns = now_ns + 9_000_000_000;

    let vesting = deploy_vesting(
        &worker,
        &owner,
        &ft,
        &beneficiary,
        start_at_ns,
        cliff_at_ns,
        end_at_ns,
    )
    .await?;

    let config_before = get_config(&vesting).await?;
    assert_eq!(config_before.owner_id, owner.id().to_string());
    assert_eq!(config_before.token_id, ft.id().to_string());
    assert_eq!(config_before.beneficiary_id, beneficiary.id().to_string());
    assert_eq!(config_before.total_amount, VESTING_TOTAL.to_string());
    assert_eq!(config_before.claimed_amount, "0");
    assert_eq!(config_before.start_at_ns, start_at_ns);
    assert_eq!(config_before.cliff_at_ns, cliff_at_ns);
    assert_eq!(config_before.end_at_ns, end_at_ns);
    assert!(!config_before.funded);

    ft_register(&ft, &owner, vesting.id()).await?;
    fund_vesting(&ft, &owner, &vesting, VESTING_TOTAL)
        .await?
        .into_result()?;

    let config_after = get_config(&vesting).await?;
    assert!(config_after.funded);

    let status = get_status(&vesting).await?;
    assert_eq!(status.total_amount, VESTING_TOTAL.to_string());
    assert_eq!(status.claimed_amount, "0");
    assert_eq!(status.vested_amount, "0");
    assert_eq!(status.claimable_amount, "0");
    assert_eq!(status.unvested_amount, VESTING_TOTAL.to_string());
    assert!(status.funded);
    assert!(status.now_ns >= start_at_ns);

    Ok(())
}

async fn founder_status_after(
    elapsed_after_cliff_ns: u64,
) -> Result<(VestingStatusView, u64, u64)> {
    let worker = create_sandbox().await?;
    let owner = worker.dev_create_account().await?;
    let beneficiary = worker.dev_create_account().await?;
    let ft = deploy_mock_ft_with_supply(&worker, &owner, FOUNDER_VESTING_TOTAL).await?;

    let now_ns = now_nanos(&worker).await?;
    let cliff_at_ns = now_ns.saturating_sub(elapsed_after_cliff_ns);
    let start_at_ns = cliff_at_ns;
    let end_at_ns = cliff_at_ns + THIRTY_SIX_MONTHS_NS;

    let vesting = deploy_vesting_with_amount(
        &worker,
        &owner,
        &ft,
        &beneficiary,
        FOUNDER_VESTING_TOTAL,
        start_at_ns,
        cliff_at_ns,
        end_at_ns,
    )
    .await?;

    ft_register(&ft, &owner, vesting.id()).await?;
    fund_vesting(&ft, &owner, &vesting, FOUNDER_VESTING_TOTAL)
        .await?
        .into_result()?;

    let status = get_status(&vesting).await?;
    Ok((status, cliff_at_ns, end_at_ns))
}

#[tokio::test]
async fn test_views_founder_allocation_one_hour_after_cliff() -> Result<()> {
    let (status, cliff_at_ns, end_at_ns) = founder_status_after(ONE_HOUR_NS).await?;
    let expected = expected_linear_vested(
        FOUNDER_VESTING_TOTAL,
        status.now_ns,
        cliff_at_ns,
        end_at_ns,
    );

    assert!(status.now_ns >= cliff_at_ns + ONE_HOUR_NS);
    assert!(status.now_ns < end_at_ns);
    assert_eq!(status.total_amount, FOUNDER_VESTING_TOTAL.to_string());
    assert_eq!(status.vested_amount, expected.to_string());
    assert_eq!(status.claimable_amount, expected.to_string());
    assert_ne!(
        status.vested_amount, "3593479307339594141399",
        "saturated u128 overflow must not freeze vested amount"
    );

    Ok(())
}

#[tokio::test]
async fn test_views_founder_allocation_at_midpoint() -> Result<()> {
    let (status, cliff_at_ns, end_at_ns) =
        founder_status_after(THIRTY_SIX_MONTHS_NS / 2).await?;
    let expected = expected_linear_vested(
        FOUNDER_VESTING_TOTAL,
        status.now_ns,
        cliff_at_ns,
        end_at_ns,
    );

    assert!(status.now_ns > cliff_at_ns);
    assert!(status.now_ns < end_at_ns);
    assert_eq!(status.vested_amount, expected.to_string());
    assert_eq!(status.claimable_amount, expected.to_string());

    Ok(())
}

#[tokio::test]
async fn test_views_founder_allocation_near_end() -> Result<()> {
    let (status, cliff_at_ns, end_at_ns) =
        founder_status_after(THIRTY_SIX_MONTHS_NS - ONE_HOUR_NS).await?;
    let expected = expected_linear_vested(
        FOUNDER_VESTING_TOTAL,
        status.now_ns,
        cliff_at_ns,
        end_at_ns,
    );

    assert!(status.now_ns > cliff_at_ns);
    assert!(status.now_ns < end_at_ns);
    assert_eq!(status.vested_amount, expected.to_string());
    assert!(
        expected > FOUNDER_VESTING_TOTAL / 2,
        "near-end fixture should be past the midpoint"
    );

    Ok(())
}

#[tokio::test]
async fn test_views_1e26_allocation_at_midpoint() -> Result<()> {
    let worker = create_sandbox().await?;
    let owner = worker.dev_create_account().await?;
    let beneficiary = worker.dev_create_account().await?;
    let total = 100_000_000_000_000_000_000_000_000u128;
    let ft = deploy_mock_ft_with_supply(&worker, &owner, total).await?;

    let now_ns = now_nanos(&worker).await?;
    let cliff_at_ns = now_ns.saturating_sub(THIRTY_SIX_MONTHS_NS / 2);
    let end_at_ns = cliff_at_ns + THIRTY_SIX_MONTHS_NS;

    let vesting = deploy_vesting_with_amount(
        &worker,
        &owner,
        &ft,
        &beneficiary,
        total,
        cliff_at_ns,
        cliff_at_ns,
        end_at_ns,
    )
    .await?;

    ft_register(&ft, &owner, vesting.id()).await?;
    fund_vesting(&ft, &owner, &vesting, total)
        .await?
        .into_result()?;

    let status = get_status(&vesting).await?;
    let expected = expected_linear_vested(total, status.now_ns, cliff_at_ns, end_at_ns);
    assert_eq!(status.vested_amount, expected.to_string());

    Ok(())
}