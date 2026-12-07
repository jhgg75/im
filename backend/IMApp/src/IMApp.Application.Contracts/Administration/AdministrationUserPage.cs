using System.ComponentModel.DataAnnotations;

namespace IMApp.Application.Administration;

public sealed class AdministrationUserPage : AdministrationPage
{
    public bool? IsOnline { get; init; }

    [RegularExpression("normal|temporary|permanent")]
    public string? AccountStatus { get; init; }

    [RegularExpression("password|github|gitee")]
    public string? RegistrationSource { get; init; }
}
