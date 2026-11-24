"""Tests for the synthetic Moldova-like 110/10 kV pandapower feeder."""

from __future__ import annotations

from src.grid.moldova_feeder import MoldovaFeederTwin


def test_feeder_convergence_and_nominal_voltages():
    twin = MoldovaFeederTwin(seed=42, dt_minutes=5.0)
    truth, _ = twin.step(tick=1, sim_hour=12.0)

    assert truth.converged is True
    assert truth.unsupplied_mw == 0.0
    assert truth.total_served_mw > 10.0
    assert truth.pv_gen_mw > 0.5  # midday PV active

    for bid, bm in truth.buses.items():
        assert bm.energized is True
        assert 0.94 <= bm.vm_pu <= 1.05, f"Unexpected voltage on {bid}: {bm.vm_pu}"


def test_breaker_open_causes_deenergization_and_mwh_shed():
    twin = MoldovaFeederTwin(seed=42, dt_minutes=5.0)
    twin.set_breaker("CB_FA", False)
    truth, _ = twin.step(tick=1, sim_hour=18.0)
    twin.finalize_tick_shed(truth)

    assert truth.converged is True
    assert truth.buses["B2_10kV_Spital_Nod"].energized is False
    assert truth.buses["B3_10kV_Spital_Regional"].energized is False
    assert truth.buses["B4_10kV_Termoelectrica_Pump"].energized is False
    # Civic feeder loss should exceed 3 MW
    assert truth.unsupplied_mw > 3.0
    assert truth.cumulative_mwh_shed > 0.25
