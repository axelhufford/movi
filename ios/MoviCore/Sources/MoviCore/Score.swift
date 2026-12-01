/// Scores are positional: first is 10, last is 0, the rest are spread evenly.
public func score(index: Int, total: Int) -> Double {
    guard total > 1 else { return 10 }
    let exact = 10.0 * (1 - Double(index) / Double(total - 1))
    return (exact * 10).rounded() / 10
}
